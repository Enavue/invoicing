//! Keep a verified local checkpoint and deliver ciphertext without an unlocked session.
use crate::{access, money::Result, vault};
use base64::prelude::*;
use rusqlite::{params, Connection, TransactionBehavior};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};
const IO: &str = "Cannot verify the backup. Check storage access and free space.";
const MISSING: &str = "Destination unavailable. Reconnect it or choose another destination.";
const WAIT: &str = "Choose a linked OneDrive account or a paired external drive.";
const LOCAL: &str = "Enavue-pending.enavue";
fn io<T, E>(r: std::result::Result<T, E>) -> Result<T> {
    r.map_err(|_| IO)
}
struct Target {
    id: String,
    folder: PathBuf,
}
fn targets(root: &Path) -> Vec<Target> {
    #[cfg(any(test, feature = "desktop-smoke"))]
    {
        vec![Target {
            id: "Test drive".into(),
            folder: root.join("test-drive"),
        }]
    }
    #[cfg(not(any(test, feature = "desktop-smoke")))]
    {
        let mut list = Vec::new();
        #[cfg(windows)]
        {
            use winreg::{enums::HKEY_CURRENT_USER, RegKey};
            if let Ok(accounts) = RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey(r"Software\Microsoft\OneDrive\Accounts")
            {
                for name in accounts.enum_keys().flatten() {
                    if let Ok(account) = accounts.open_subkey(&name) {
                        let Ok(path): std::io::Result<String> = account.get_value("UserFolder")
                        else {
                            continue;
                        };
                        let Ok(email): std::io::Result<String> = account.get_value("UserEmail")
                        else {
                            continue;
                        };
                        let folder = PathBuf::from(path);
                        if !email.is_empty() && folder.is_absolute() && folder.is_dir() {
                            let hash =
                                BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(email.as_bytes()));
                            list.push(Target {
                                id: format!("OneDrive {name} · {}", &hash[..16]),
                                folder,
                            });
                        }
                    }
                }
            }
            for letter in 'D'..='Z' {
                let folder = PathBuf::from(format!("{letter}:\\"));
                if root.starts_with(&folder) {
                    continue;
                }
                let marker = folder.join(".enavue-backup-drive");
                if let Ok(text) = fs::read_to_string(marker) {
                    if let Ok(id) = uuid::Uuid::parse_str(text.trim()) {
                        list.push(Target {
                            id: format!("External drive {id}"),
                            folder,
                        });
                    }
                }
            }
        }
        list
    }
}
fn db(root: &Path) -> Result<Connection> {
    let c = io(Connection::open(root.join("offsite.sqlite3")))?;
    io(c.execute_batch("PRAGMA trusted_schema=OFF;
 CREATE TABLE IF NOT EXISTS mirror(id INTEGER PRIMARY KEY CHECK(id=1),target TEXT,hours INTEGER,rev INTEGER,checked INTEGER,saved INTEGER,digest TEXT,file TEXT,error TEXT);
 INSERT OR IGNORE INTO mirror VALUES(1,'',0,1,0,0,'','','');"))?;
    Ok(c)
}
fn status(c: &Connection, list: &[Target]) -> Result<Value> {
    let mut v=io(c.query_row("SELECT target,hours,rev,datetime(nullif(checked,0),'unixepoch','localtime'),datetime(nullif(saved,0),'unixepoch','localtime'),file,error FROM mirror",[],|r|Ok(json!({
 "target":r.get::<_,String>(0)?,"hours":r.get::<_,i64>(1)?,"rev":r.get::<_,i64>(2)?,
 "checked":r.get::<_,Option<String>>(3)?,"saved":r.get::<_,Option<String>>(4)?,"file":r.get::<_,String>(5)?,"error":r.get::<_,String>(6)?
 }))))?;
    v["choices"] = json!(list
        .iter()
        .map(|t| json!({"id":t.id,"path":t.folder.join("Enavue Backups")}))
        .collect::<Vec<_>>());
    Ok(v)
}
fn read(path: &Path) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    if !io(path.symlink_metadata())?.is_file() {
        return Err(IO);
    }
    io(io(fs::File::open(path))?
        .take((vault::LIMIT + 53) as u64)
        .read_to_end(&mut bytes))?;
    if bytes.len() < 564 || bytes.len() > vault::LIMIT + 52 || !bytes.starts_with(access::MAGIC) {
        return Err("Only encrypted workspaces can be copied. Complete password setup first.");
    }
    Ok(bytes)
}
fn publish(path: &Path, bytes: &[u8], replace: bool) -> Result<()> {
    let mut tmp = io(tempfile::NamedTempFile::new_in(path.parent().ok_or(IO)?))?;
    io(tmp.write_all(bytes))?;
    io(tmp.as_file().sync_all())?;
    if read(tmp.path())? != bytes {
        return Err(IO);
    }
    if replace {
        io(tmp.persist(path))?;
    } else {
        io(tmp.persist_noclobber(path))?;
    }
    if read(path)? != bytes {
        return Err(IO);
    }
    Ok(())
}
fn copy(root: &Path, c: &Connection, list: &[Target], target: &str) -> Result<()> {
    let bytes = {
        let _guard = access::lock(root)?;
        read(&root.join("workspace.sqlite3"))?
    };
    let dir = root.join("backups");
    io(fs::create_dir_all(&dir))?;
    let checkpoint = dir.join(LOCAL);
    if read(&checkpoint).as_deref() != Ok(bytes.as_slice()) {
        publish(&checkpoint, &bytes, true)?;
    }
    io(c.execute("UPDATE mirror SET checked=unixepoch()", []))?;
    if target.is_empty() {
        return Err(WAIT);
    }
    let dest = list
        .iter()
        .find(|t| t.id == target && t.folder.is_dir())
        .ok_or(MISSING)?;
    let dir = dest.folder.join("Enavue Backups");
    if !dir.exists() {
        io(fs::create_dir(&dir))?;
    }
    if !io(dir.symlink_metadata())?.is_dir() {
        return Err(IO);
    }
    let digest = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(&bytes));
    let (last, name): (String, String) =
        io(c.query_row("SELECT digest,file FROM mirror", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        }))?;
    if last == digest
        && name.starts_with("Enavue-offsite-")
        && Path::new(&name).components().count() == 1
        && read(&dir.join(name)).as_deref() == Ok(bytes.as_slice())
    {
        io(c.execute("UPDATE mirror SET error=''", []))?;
        return Ok(());
    }
    let stamp: String =
        io(c.query_row("SELECT strftime('%Y%m%d-%H%M%S','now')", [], |r| r.get(0)))?;
    let name = format!("Enavue-offsite-{stamp}-{}.enavue", uuid::Uuid::new_v4());
    publish(&dir.join(&name), &bytes, false)?;
    io(c.execute(
        "UPDATE mirror SET saved=unixepoch(),digest=?1,file=?2,error=''",
        params![digest, name],
    ))?;
    Ok(())
}
pub fn manual(
    root: &std::path::Path,
    input: serde_json::Value,
) -> crate::money::Result<serde_json::Value> {
    let label = match input["action"].as_str() {
        Some("save") => Some("Offsite schedule saved"),
        Some("now") => Some("Offsite backup requested"),
        _ => None,
    };
    let result = run(root, input)?;
    if let Some(label) = label {
        crate::accounts::event(root, "owner", label, "")?;
    }
    Ok(result)
}
pub fn run(root: &Path, input: Value) -> Result<Value> {
    let mut conn = db(root)?;
    let tx = io(conn.transaction_with_behavior(TransactionBehavior::Immediate))?;
    let action = input["action"].as_str().ok_or(IO)?;
    let list = targets(root);
    match action {
        "prepare" => {
            io(tx.execute(
                "UPDATE mirror SET hours=24,rev=rev+1 WHERE rev=1 AND hours=0",
                [],
            ))?;
        }
        "save" => {
            let target = input["target"].as_str().ok_or(IO)?;
            let hours = input["hours"]
                .as_i64()
                .filter(|h| matches!(h, 0 | 1 | 24 | 168))
                .ok_or(IO)?;
            if hours > 0 && !target.is_empty() && !list.iter().any(|t| t.id == target) {
                return Err(MISSING);
            }
            if io(tx.execute("UPDATE mirror SET target=?1,hours=?2,rev=rev+1,error='',checked=0,saved=CASE WHEN target=?1 THEN saved ELSE 0 END,digest=CASE WHEN target=?1 THEN digest ELSE '' END,file=CASE WHEN target=?1 THEN file ELSE '' END WHERE rev=?3",params![target,hours,input["rev"].as_i64()]))?!=1{return Err("Backup settings changed. Refresh and try again.")}
        }
        "now" | "tick" | "status" => (),
        _ => return Err(IO),
    }
    let (target,due):(String,bool)=io(tx.query_row("SELECT target,hours>0 AND (checked+hours*3600<=unixepoch() OR (error<>'' AND target<>'')) FROM mirror",[],|r|Ok((r.get(0)?,r.get(1)?))))?;
    if action == "now" || (action != "status" && due) {
        if let Err(msg) = copy(root, &tx, &list, &target) {
            io(tx.execute("UPDATE mirror SET error=?1", [msg]))?;
        }
    }
    let value = status(&tx, &list)?;
    io(tx.commit())?;
    Ok(value)
}
#[test]
fn locked_retry_and_restore() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let session = access::Session::default();
    let phrase = uuid::Uuid::new_v4().to_string();
    session
        .command(
            root,
            json!({"action":"setup","phrase":phrase,"confirm":phrase}),
            None,
        )
        .unwrap();
    session
        .run(root, |db| {
            db.save(
                serde_json::from_value(
                    json!({"name":"Remote Studio","currency":"EUR","revision":0}),
                )
                .unwrap(),
            )
        })
        .unwrap();
    session
        .command(root, json!({"action":"lock"}), None)
        .unwrap();
    let save = json!({"action":"save","target":"Test drive","hours":1,"rev":1});
    assert!(run(
        root,
        json!({"action":"save","target":"../private","hours":1,"rev":1})
    )
    .is_err());
    let blocked = run(root, save.clone()).unwrap();
    assert_eq!(blocked["error"], MISSING);
    assert!(blocked["saved"].is_null());
    assert!(run(root, save).is_err());
    let drive = root.join("test-drive");
    fs::create_dir(&drive).unwrap();
    let retry = run(root, json!({"action":"tick"})).unwrap();
    assert_eq!(retry["error"], "");
    let dir = drive.join("Enavue Backups");
    let dest = dir.join(retry["file"].as_str().unwrap());
    assert_eq!(
        fs::read(&dest).unwrap(),
        fs::read(root.join("workspace.sqlite3")).unwrap()
    );
    run(root, json!({"action":"now"})).unwrap();
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
    let fresh = root.join("fresh");
    let session = access::Session::default();
    session
        .command(
            &fresh,
            json!({"action":"setup","phrase":phrase,"confirm":phrase}),
            None,
        )
        .unwrap();
    fs::create_dir(fresh.join("backups")).unwrap();
    let file = &retry["file"];
    fs::copy(&dest, fresh.join("backups").join(file.as_str().unwrap())).unwrap();
    let preview = session
        .run(&fresh, |db| {
            crate::recovery::run(db, json!({"action":"inspect","file":file,"phrase":phrase}))
        })
        .unwrap();
    session.run(&fresh,|db|crate::recovery::run(db,json!({"action":"restore","phrase":phrase,"file":file,"confirmation":"RESTORE","preview":preview}))).unwrap();
    assert_eq!(
        session.run(&fresh, |db| Ok(json!(db.read()?))).unwrap()["name"],
        "Remote Studio"
    );
    fs::write(&dest, b"damaged").unwrap();
    let repaired = run(root, json!({"action":"now"})).unwrap();
    assert_ne!(file, &repaired["file"]);
    fs::write(root.join("workspace.sqlite3"), b"SQLite format 3").unwrap();
    assert_ne!(run(root, json!({"action":"now"})).unwrap()["error"], "");
    assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
}
pub fn start(root: PathBuf) {
    std::thread::spawn(move || loop {
        if root.join("offsite.sqlite3").is_file() && crate::storage::check(&root).is_ok() {
            let _ = run(&root, json!({"action":"tick"}));
        }
        std::thread::sleep(Duration::from_secs(60));
    });
}
