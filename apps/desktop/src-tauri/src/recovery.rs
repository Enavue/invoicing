//! Machine-local preferences live outside the data being restored.
use crate::{
    money::{self, Result},
    store::Database,
};
use rusqlite::{params, types::Value as Cell, Connection, TransactionBehavior};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use uuid::Uuid;
const INVALID: &str = "Invalid or incompatible backup. Choose a verified Enavue v2 snapshot.";
const BUSY: &str = "Recovery storage unavailable. Check free space and close other operations.";
fn io<T, E>(r: std::result::Result<T, E>) -> Result<T> {
    r.map_err(|_| BUSY)
}
fn root(db: &Database) -> Result<&Path> {
    if let Some((path, _)) = &db.1 {
        return Ok(path);
    }
    Path::new(db.0.path().ok_or(BUSY)?).parent().ok_or(BUSY)
}
fn config(root: &Path) -> Result<Connection> {
    let c = io(Connection::open(root.join("recovery.sqlite3")))?;
    io(c.execute_batch("PRAGMA trusted_schema=OFF;
 CREATE TABLE IF NOT EXISTS plan(id INTEGER PRIMARY KEY CHECK(id=1),base TEXT,folder TEXT,hours INTEGER,last INTEGER,error TEXT,revision INTEGER);
 INSERT OR IGNORE INTO plan VALUES(1,'Local','',0,0,'',1);"))?;
    Ok(c)
}
fn location(root: &Path, base: &str, folder: &str) -> Result<PathBuf> {
    let dir = match base {
        "Local" => root.join("backups"),
        "Documents" if crate::storage::managed(root) => root.join("backups").join("Documents"),
        "Documents" => dirs::document_dir()
            .ok_or("Documents is unavailable.")?
            .join("Enavue Backups"),
        _ => return Err("Unknown backup destination."),
    };
    if folder.is_empty() {
        return Ok(dir);
    }
    if folder.len() > 48
        || !folder
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b' ' | b'-' | b'_'))
        || folder != folder.trim()
    {
        return Err("Use up to 48 letters, digits, spaces, hyphens or underscores.");
    }
    Ok(dir.join(folder))
}
fn folder(root: &Path, c: &Connection) -> Result<PathBuf> {
    let (base, sub): (String, String) = io(c.query_row("SELECT base,folder FROM plan", [], |r| {
        Ok((r.get(0)?, r.get(1)?))
    }))?;
    location(root, &base, &sub)
}
pub fn destination(db: &Database) -> Result<PathBuf> {
    let dir = root(db)?;
    folder(dir, &config(dir)?)
}
fn valid_name(s: &str) -> bool {
    s.starts_with("Enavue-")
        && (s.ends_with(".sqlite3") || s.ends_with(".enavue"))
        && s.len() <= 100
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_'))
}
fn list_files(dest: &Path) -> Result<Vec<String>> {
    let mut files = Vec::new();
    if io(dest.try_exists())? {
        for entry in io(std::fs::read_dir(dest))? {
            let e = io(entry)?;
            let name = e.file_name().to_string_lossy().into_owned();
            if valid_name(&name) && io(e.file_type())?.is_file() {
                files.push(name)
            }
        }
    }
    files.sort_unstable_by(|a, b| b.cmp(a));
    Ok(files)
}
fn status(dir: &Path, c: &Connection) -> Result<Value> {
    let dest = folder(dir, c);
    let mut result=io(c.query_row("SELECT base,folder,hours,datetime(nullif(last,0),'unixepoch','localtime'),error,revision FROM plan",[],|r|Ok(json!({
 "base":r.get::<_,String>(0)?,"folder":r.get::<_,String>(1)?,"hours":r.get::<_,i64>(2)?,"last":r.get::<_,Option<String>>(3)?,"error":r.get::<_,String>(4)?,"revision":r.get::<_,i64>(5)?
 }))))?;
    // Keep destination controls usable even when the old folder is offline.
    result["path"] = json!(dest.as_ref().ok());
    match dest.and_then(|path| list_files(&path)) {
        Ok(files) => result["files"] = json!(files),
        Err(_) => {
            result["files"] = json!([]);
            result["error"] = json!("Cannot read the backup folder. Choose another location.");
        }
    }
    Ok(result)
}
pub fn start(dir: PathBuf, session: crate::access::Session) {
    crate::offsite::start(dir.clone());
    std::thread::spawn(move || loop {
        if session.ready()
            && crate::storage::check(&dir).is_ok()
            && dir.join("recovery.sqlite3").exists()
            && dir.join("workspace.sqlite3").exists()
            && crate::license::paid(&dir)
        {
            if let Err(e) = session.run(&dir, |db| tick_db(&dir, db)) {
                eprintln!("Scheduled backup: {e}")
            }
        }
        std::thread::sleep(std::time::Duration::from_secs(60));
    });
}
#[cfg(test)]
pub(crate) fn tick(dir: &Path) -> Result<()> {
    tick_db(dir, &crate::open_at(dir)?)
}
fn tick_db(dir: &Path, db: &Database) -> Result<()> {
    let mut config = config(dir)?;
    // The sidecar write lock serializes timers in desktop and browser processes.
    let tx = io(config.transaction_with_behavior(TransactionBehavior::Immediate))?;
    let due: bool = io(tx.query_row(
        "SELECT hours>0 AND last+hours*3600<=unixepoch() FROM plan",
        [],
        |r| r.get(0),
    ))?;
    if due {
        let result = folder(dir, &tx).and_then(|path| db.snapshot(&path));
        match result {
            Ok(_) => {
                io(tx.execute("UPDATE plan SET last=unixepoch(),error=''", []))?;
            }
            Err(e) => {
                io(tx.execute("UPDATE plan SET error=?1", [e]))?;
            }
        }
    }
    io(tx.commit())
}
pub fn run(db: &mut Database, input: Value) -> Result<Value> {
    let dir = root(db)?.to_owned();
    let mut c = config(&dir)?;
    match input["action"].as_str() {
        Some("protect") => {
            let lock = io(c.transaction_with_behavior(TransactionBehavior::Immediate))?;
            let dest = folder(&dir, &lock)?;
            crate::vault::save(db, &dest, &input)
        }
        Some("status") => status(&dir, &c),
        Some("configure") => {
            let base = input["base"].as_str().ok_or(BUSY)?;
            let sub = input["folder"].as_str().ok_or(BUSY)?;
            let hours = input["hours"]
                .as_i64()
                .filter(|n| matches!(n, 0 | 1 | 24 | 168))
                .ok_or("Select a backup interval.")?;
            let path = location(&dir, base, sub)?;
            io(std::fs::create_dir_all(path))?;
            if io(c.execute("UPDATE plan SET base=?1,folder=?2,hours=?3,last=0,error='',revision=revision+1 WHERE revision=?4",params![base,sub,hours,input["revision"].as_i64()]))?!=1{return Err("Backup preferences changed. Reload and retry.")}
            if hours > 0 {
                tick_db(&dir, db)?
            }
            status(&dir, &c)
        }
        Some("inspect" | "restore") => {
            let lock = io(c.transaction_with_behavior(TransactionBehavior::Immediate))?;
            let file = input["file"]
                .as_str()
                .filter(|s| valid_name(s))
                .ok_or(INVALID)?;
            let path = folder(&dir, &lock)?.join(file);
            if !io(path.symlink_metadata())?.is_file() {
                return Err(INVALID);
            }
            let src = if file.ends_with(".enavue") {
                crate::vault::open(&path, &input)?
            } else {
                Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(|_| INVALID)?
            };
            io(src.execute_batch("PRAGMA trusted_schema=OFF; BEGIN"))?;
            let source = Database(src, None);
            let canonical = io(Database::open(Path::new(":memory:")))?;
            let summary = validate(&source, &canonical).map_err(|_| INVALID)?;
            let stamp = db.revision()?;
            if let Some(p) = db.read()? {
                if summary["id"] != p.id {
                    return Err("This backup belongs to another business.");
                }
            }
            use sha2::{Digest, Sha256};
            let mut checksum = Sha256::new();
            use std::io::Read;
            let mut f = io(std::fs::File::open(path))?;
            let mut buffer = [0u8; 16384];
            loop {
                let n = io(f.read(&mut buffer))?;
                if n == 0 {
                    break;
                }
                checksum.update(&buffer[..n]);
            }
            let preview = json!({"fingerprint":checksum.finalize().to_vec(),"source":summary,"current":stamp,"file":file,"plan":status(&dir,&lock)?["revision"]});
            if input["action"] == "inspect" {
                return Ok(preview);
            }
            if input["confirmation"] != "RESTORE" || input["preview"] != preview {
                return Err("Check the backup again before restoring.");
            }
            let safety = if db.read()?.is_some() {
                Some(db.snapshot(&dir.join("backups"))?)
            } else {
                None
            };
            replace(db, &source, &canonical, &stamp, None)?;
            Ok(json!({"safety":safety}))
        }
        _ => Err("Unknown recovery request."),
    }
}
fn schema(db: &Connection) -> Result<Vec<String>> {
    let mut stmt=io(db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name <> 'sync_state' AND name NOT LIKE 'sqlite_%' ORDER BY type,name"))?;
    let rows = io(stmt.query_map([], |r| r.get::<_, String>(0)))?;
    io(rows.collect())
}
pub(crate) fn validate(src: &Database, canonical: &Database) -> Result<Value> {
    let c = &src.0;
    if io(c.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)))? != 2
        || schema(c)? != schema(&canonical.0)?
        || io(c.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0)))? != "ok"
    {
        return Err(INVALID);
    }
    let bad:bool=io(c.query_row("SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)
 OR EXISTS(SELECT 1 FROM balances JOIN document d ON d.id=balances.document WHERE collected>d.total OR d.status<>'Issued')
 OR EXISTS(SELECT 1 FROM payment p JOIN document d ON d.id=p.document LEFT JOIN reversal r ON r.payment=p.id WHERE d.kind<>'Invoice' OR p.paid<d.issued OR r.reversed<p.paid)
 OR EXISTS(SELECT 1 FROM customer WHERE json_type(details)<>'object')
 OR EXISTS(SELECT 1 FROM item WHERE json_type(details)<>'object')",[],|r|r.get(0)))?;
    if bad {
        return Err(INVALID);
    }
    let p = src.read()?.ok_or(INVALID)?;
    if p.settings != json!({}) {
        crate::sales::settings(&p.settings)?
    }
    Uuid::parse_str(&p.id).map_err(|_| INVALID)?;
    let mut docs=io(c.prepare("SELECT header,totals,(SELECT json_group_array(json(detail) ORDER BY position) FROM line WHERE document=d.id) FROM document d"))?;
    let mut rows = io(docs.query([]))?;
    let mut count = 0;
    while let Some(row) = io(rows.next())? {
        let parse = |i: usize| -> Result<Value> {
            serde_json::from_str(&io(row.get::<_, String>(i))?).map_err(|_| INVALID)
        };
        let h = parse(0)?;
        if !h["buyer"].is_object()
            || !h["seller"].is_string()
            || !h["name"].is_string()
            || !h["settings"].is_object()
        {
            return Err(INVALID);
        }
        if h["settings"] != json!({}) {
            crate::sales::settings(&h["settings"])?
        }
        let pricing=serde_json::from_value(json!({"lines":parse(2)?,"percent":h["percent"],"charges":h["charges"],"discount":h["discount"]})).map_err(|_|INVALID)?;
        if json!(money::calculate(&pricing)?) != parse(1)? {
            return Err(INVALID);
        }
        count += 1;
    }
    let profile = json!(p);
    let payments: i64 = io(c.query_row("SELECT count(*) FROM payment", [], |r| r.get(0)))?;
    Ok(
        json!({"id":profile["id"],"name":profile["name"],"documents":count,"payments":payments,"version":src.revision()?["version"]}),
    )
}
// Import bound values only. Trigger definitions come from the compiled migrations.
pub(crate) fn replace(
    db: &mut Database,
    src: &Database,
    canonical: &Database,
    stamp: &Value,
    sync: Option<(&str, i64)>,
) -> Result<()> {
    let tx = io(db
        .0
        .transaction_with_behavior(TransactionBehavior::Immediate))?;
    let version: i64 = io(
        tx.query_row("SELECT coalesce(max(version),0) FROM audit", [], |r| {
            r.get(0)
        }),
    )?;
    if stamp["version"] != version || schema(&tx)? != schema(&canonical.0)? {
        return Err("Workspace changed. Check the backup again.");
    }
    let mut stmt = io(canonical
        .0
        .prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger'"))?;
    let triggers = io(io(
        stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
    )?
    .collect::<rusqlite::Result<Vec<_>>>())?;
    for (name, _) in &triggers {
        io(tx.execute_batch(&format!("DROP TRIGGER {name}")))?;
    }
    // Keep the highest number allocated in either timeline.
    io(tx.execute_batch(
        "PRAGMA defer_foreign_keys=ON; CREATE TEMP TABLE counters AS SELECT * FROM series;",
    ))?;
    let tables = [
        "business", "series", "customer", "item", "document", "line", "payment", "reversal",
        "audit",
    ];
    for table in tables.iter().rev() {
        io(tx.execute(&format!("DELETE FROM {table}"), []))?;
    }
    for table in tables {
        let mut read = io(src
            .0
            .prepare(&format!("SELECT * FROM {table} ORDER BY rowid")))?;
        let n = read.column_count();
        let slots = vec!["?"; n].join(",");
        let mut insert = io(tx.prepare(&format!("INSERT INTO {table} VALUES({slots})")))?;
        let mut rows = io(read.query([]))?;
        while let Some(row) = io(rows.next())? {
            let values = io((0..n)
                .map(|i| row.get::<_, Cell>(i))
                .collect::<rusqlite::Result<Vec<_>>>())?;
            io(insert.execute(rusqlite::params_from_iter(values)))?;
        }
    }
    io(tx.execute_batch("INSERT INTO series SELECT * FROM counters WHERE true ON CONFLICT(business,prefix) DO UPDATE SET next=max(series.next,excluded.next); DROP TABLE counters;"))?;
    io(tx.execute(
        "UPDATE business SET revision=max(revision,?1)+1",
        [stamp["profile"].as_i64()],
    ))?;
    io(tx.execute("INSERT INTO audit(business,operation,digest,action,target) SELECT id,?1,X'','Backup restored',id FROM business",[Uuid::new_v4().to_string()]))?;
    if let Some((device, remote)) = sync {
        if io(tx.execute("UPDATE sync_state SET remote=?1,ack=(SELECT max(version) FROM audit),conflict=0 WHERE device=?2 AND remote<?1",params![remote,device]))?!=1{return Err("Sync state changed. Refresh first.")}
    }
    for (_, sql) in triggers {
        io(tx.execute_batch(&sql))?;
    }
    if schema(&tx)? != schema(&canonical.0)?
        || io(tx.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0)))? != "ok"
        || io(tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
            [],
            |r| r.get::<_, bool>(0),
        ))?
    {
        return Err(INVALID);
    }
    io(tx.commit())
}
