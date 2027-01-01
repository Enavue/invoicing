//! One unlocked key per launcher. Serialize read/modify/publish across processes.
use crate::{money::Result, store::Database, vault};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
#[test]
fn encrypted_migration_and_two_launchers() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let path = dir.join("workspace.sqlite3");
    let mut db = crate::open_at(dir).unwrap();
    db.save(
        serde_json::from_value(json!({"name":"Legacy","currency":"USD","revision":0})).unwrap(),
    )
    .unwrap();
    drop(db);
    let first = Session::default();
    let second = Session::default();
    let phrase = uuid::Uuid::new_v4().to_string();
    let setup = json!({"action":"setup","phrase":phrase,"confirm":phrase});
    let login = json!({"action":"login","phrase":phrase});
    assert!(first.run(dir, |db| db.ledger()).is_err());
    fs::write(dir.join("workspace.sqlite3-journal"), b"busy").unwrap();
    assert!(first.command(dir, setup.clone(), None).is_err());
    assert!(fs::read(&path).unwrap().starts_with(b"SQLite"));
    fs::remove_file(dir.join("workspace.sqlite3-journal")).unwrap();
    #[cfg(windows)]
    {
        let reader = File::open(&path).unwrap();
        assert!(first.command(dir, setup.clone(), None).is_err());
        drop(reader);
    }
    first.command(dir, setup.clone(), None).unwrap();
    assert!(fs::read(&path).unwrap().starts_with(MAGIC));
    assert!(second.command(dir, setup, None).is_err());
    assert!(Session::default()
        .command(
            dir,
            json!({"action":"login","phrase":"incorrect password"}),
            None
        )
        .is_err());
    let token = second.command(dir, login.clone(), None).unwrap();
    assert!(second.authorize(Some("wrong")).is_err());
    second.authorize(token.as_str()).unwrap();
    let read = |db: &mut Database| Ok(json!(db.read()?));
    assert_eq!(second.run(dir, read).unwrap()["name"], "Legacy");
    first
        .run(dir, |db| {
            db.save(
                serde_json::from_value(json!({"name":"Updated","currency":"USD","revision":1}))
                    .unwrap(),
            )
        })
        .unwrap();
    assert_eq!(second.run(dir, read).unwrap()["name"], "Updated");
    let backup = second.run(dir, |db| db.backup()).unwrap();
    let source = Database(vault::open(Path::new(&backup), &login).unwrap(), None);
    assert_eq!(json!(source.read().unwrap())["name"], "Updated");
    let scheduled=first.run(dir,|db|crate::recovery::run(db,json!({"action":"configure","base":"Local","folder":"Daily","hours":24,"revision":1}))).unwrap();
    let file = &scheduled["files"][0];
    assert!(file.as_str().unwrap().ends_with(".enavue"));
    let preview = first
        .run(dir, |db| {
            crate::recovery::run(db, json!({"action":"inspect","phrase":phrase,"file":file}))
        })
        .unwrap();
    let restored=first.run(dir,|db|crate::recovery::run(db,json!({"action":"restore","preview":preview,"confirmation":"RESTORE","phrase":phrase,"file":file}))).unwrap();
    assert!(fs::read(restored["safety"].as_str().unwrap())
        .unwrap()
        .starts_with(vault::MAGIC));
    first.command(dir, json!({"action":"lock"}), None).unwrap();
    assert!(first.run(dir, read).is_err());
    second.0.lock().unwrap().active.as_mut().unwrap().last -= TTL;
    assert!(!second.ready());
    first.command(dir, login, None).unwrap();
    let mut bytes = fs::read(&path).unwrap();
    bytes[50] ^= 1;
    fs::write(&path, &bytes).unwrap();
    assert!(first.run(dir, read).is_err());
    assert_eq!(bytes, fs::read(&path).unwrap());
}
pub(crate) const MAGIC: &[u8; 8] = b"ENVLIVE1";
const LOCKED: &str = "Workspace locked.";
const IO: &str =
    "Workspace unavailable. Check the drive, available space and other running versions.";
const INVALID: &str = "Incorrect password or damaged workspace.";
const LARGE: &str = "Workspace exceeds the 64 MiB limit. No changes saved.";
const TTL: Duration = Duration::from_secs(900);
pub struct Key {
    salt: [u8; 16],
    key: aead::LessSafeKey,
}
impl Key {
    fn read(&self, path: &Path, magic: &[u8; 8]) -> Result<Connection> {
        let mut file = File::open(path).map_err(|_| IO)?;
        let mut header = [0; 36];
        file.read_exact(&mut header).map_err(|_| INVALID)?;
        if &header[..8] != magic || header[8..24] != self.salt {
            return Err(INVALID);
        }
        let mut bytes = Vec::new();
        file.take((vault::LIMIT + 17) as u64)
            .read_to_end(&mut bytes)
            .map_err(|_| IO)?;
        if bytes.len() > vault::LIMIT + 16 {
            return Err(LARGE);
        }
        let nonce = aead::Nonce::try_assume_unique_for_key(&header[24..]).map_err(|_| INVALID)?;
        let plain = self
            .key
            .open_in_place(nonce, aead::Aad::from(magic), &mut bytes)
            .map_err(|_| INVALID)?;
        let mut conn = Connection::open_in_memory().map_err(|_| IO)?;
        conn.deserialize_read_exact("main", &plain[..], plain.len(), false)
            .map_err(|_| INVALID)?;
        conn.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA journal_mode=MEMORY;").map_err(|_|INVALID)?;
        Ok(conn)
    }
    fn publish(
        &self,
        db: &Connection,
        path: &Path,
        magic: &[u8; 8],
        replace: bool,
        legacy: Option<File>,
    ) -> Result<()> {
        let data = db.serialize("main").map_err(|_| IO)?;
        if data.len() > vault::LIMIT {
            return Err(LARGE);
        }
        let mut bytes = data.to_vec();
        let mut nonce = [0; 12];
        SystemRandom::new().fill(&mut nonce).map_err(|_| IO)?;
        self.key
            .seal_in_place_append_tag(
                aead::Nonce::assume_unique_for_key(nonce),
                aead::Aad::from(magic),
                &mut bytes,
            )
            .map_err(|_| IO)?;
        let mut stage =
            tempfile::NamedTempFile::new_in(path.parent().ok_or(IO)?).map_err(|_| IO)?;
        for part in [magic.as_slice(), &self.salt, &nonce, &bytes] {
            stage.write_all(part).map_err(|_| IO)?;
        }
        stage.as_file().sync_all().map_err(|_| IO)?;
        drop(bytes);
        let verified = self.read(stage.path(), magic)?;
        if *verified.serialize("main").map_err(|_| IO)? != *data {
            return Err(IO);
        }
        // Windows requires the exclusive handle to close just before atomic replacement.
        drop(legacy);
        if replace {
            stage.persist(path).map_err(|_| {
                "Cannot publish encrypted database. Close other apps and check disk space."
            })?;
        } else {
            stage.persist_noclobber(path).map_err(|_| IO)?;
        }
        Ok(())
    }
    pub fn snapshot(&self, db: &Connection, folder: &Path) -> Result<String> {
        fs::create_dir_all(folder).map_err(|_| IO)?;
        let path = folder.join(format!("Enavue-workspace-{}.enavue", uuid::Uuid::new_v4()));
        self.publish(db, &path, vault::MAGIC, false, None)?;
        Ok(path.to_string_lossy().into_owned())
    }
}
pub(crate) fn lock(dir: &Path) -> Result<File> {
    fs::create_dir_all(dir).map_err(|_| IO)?;
    let file = File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("workspace.lock"))
        .map_err(|_| IO)?;
    file.lock().map_err(|_| IO)?;
    Ok(file)
}
fn header(dir: &Path) -> Result<Option<[u8; 16]>> {
    let path = dir.join("workspace.sqlite3");
    let marker = dir
        .join(".workspace-protected")
        .try_exists()
        .map_err(|_| IO)?;
    if !path.try_exists().map_err(|_| IO)? {
        return if marker { Err(IO) } else { Ok(None) };
    }
    let mut buf = [0; 24];
    File::open(path)
        .and_then(|mut f| f.read_exact(&mut buf))
        .map_err(|_| IO)?;
    if &buf[..8] == MAGIC {
        return Ok(Some(buf[8..].try_into().map_err(|_| IO)?));
    }
    if !marker && &buf[..16] == b"SQLite format 3\0" {
        Ok(None)
    } else {
        Err(IO)
    }
}
#[path = "owner_keys.rs"]
mod owner_keys;
struct Unlocked {
    pending: Option<Vec<u8>>,
    user: crate::accounts::User,
    key: Arc<Key>,
    last: Instant,
    token: String,
}
#[derive(Default)]
struct State {
    active: Option<Unlocked>,
    retry: Option<Instant>,
}
#[derive(Default, Clone)]
pub struct Session(Arc<Mutex<State>>);
impl Session {
    fn expire(state: &mut State) {
        if state
            .active
            .as_ref()
            .is_some_and(|s| s.last.elapsed() >= TTL)
        {
            state.active = None;
        }
    }
    pub fn ready(&self) -> bool {
        self.authorize(None).is_ok()
    }
    pub fn authorize(&self, token: Option<&str>) -> Result<()> {
        let mut state = self.0.lock().map_err(|_| IO)?;
        Self::expire(&mut state);
        let active = state.active.as_ref().ok_or(LOCKED)?;
        if token.is_some_and(|t| t != active.token) {
            return Err(LOCKED);
        }
        Ok(())
    }
    pub fn permit(&self, dir: &Path, token: Option<&str>, op: &str, action: &str) -> Result<bool> {
        let mut state = self.0.lock().map_err(|_| IO)?;
        Self::expire(&mut state);
        let s = state.active.as_ref().ok_or(LOCKED)?;
        if token.is_some_and(|t| t != s.token)
            || !s.user.active(dir)
            || header(dir)? != Some(s.key.salt)
        {
            return Err(LOCKED);
        }
        s.user.permit(op, action)?;
        Ok(s.user.name == "owner")
    }
    pub fn command(&self, dir: &Path, input: Value, token: Option<&str>) -> Result<Value> {
        let mut state = self.0.lock().map_err(|_| IO)?;
        Self::expire(&mut state);
        if let Some(s) = state.active.as_ref() {
            if !s.user.active(dir) || header(dir)? != Some(s.key.salt) {
                state.active = None;
            }
        }

        let action = input["action"].as_str().ok_or(LOCKED)?;
        let authorized = state
            .active
            .as_ref()
            .is_some_and(|s| token.is_none_or(|t| s.token == t));
        if matches!(
            action,
            "generateCode"
                | "activateCode"
                | "disableCode"
                | "keyStatus"
                | "rotateOwner"
                | "recoverOwner"
        ) {
            return owner_keys::handle(&mut state, dir, &input, action, authorized);
        }
        if matches!(
            action,
            "identity"
                | "users"
                | "account"
                | "remove"
                | "history"
                | "suspend"
                | "resume"
                | "password"
        ) {
            if !authorized {
                return Err(LOCKED);
            }
            let s = state.active.as_ref().ok_or(LOCKED)?;
            if action == "identity" {
                return Ok(s.user.info());
            }
            let _guard = lock(dir)?;
            if !s.user.active(dir) || header(dir)? != Some(s.key.salt) {
                return Err(LOCKED);
            }
            if action == "history" {
                s.user.permit("history", "")?;
                return crate::accounts::history(dir, &input);
            }
            if action == "password" {
                crate::accounts::throttle(dir, &s.user.name)?;
                let result = crate::accounts::change(dir, &s.user, &input);
                if result.is_err() {
                    crate::accounts::event(dir, &s.user.name, "Password change failed", "")?;
                }
                return result;
            }
            s.user.permit("manage", "")?;
            if action != "account" {
                return crate::accounts::manage(dir, &input, None);
            }
            let mut raw = vault::derive(&json!({"phrase":input["ownerPassword"]}), &s.key.salt)?;
            let check = Key {
                salt: s.key.salt,
                key: vault::workspace_key(&raw)?,
            };
            check
                .read(&dir.join("workspace.sqlite3"), MAGIC)
                .map_err(|_| "Confirm your owner password.")?;
            let result = crate::accounts::manage(dir, &input, Some(&raw));
            raw.fill(0);
            return result;
        }
        if action == "lock" || action == "touch" {
            if !authorized {
                return Err(LOCKED);
            }
            if action == "lock" {
                state.active = None
            } else if let Some(s) = &mut state.active {
                s.last = Instant::now()
            }
            return Ok(json!(true));
        }
        if action == "status" && authorized {
            return Ok(json!("open"));
        }
        let _file = lock(dir)?;
        let existing = header(dir)?;
        if action == "status" {
            return Ok(json!(if existing.is_some() { "login" } else { "setup" }));
        }
        if state.retry.is_some_and(|until| until > Instant::now()) {
            return Err("Wait a moment before trying again.");
        }
        let path = dir.join("workspace.sqlite3");
        let mut user = crate::accounts::User::owner();
        let key = if let Some(salt) = existing {
            if action != "login" {
                return Err("Password already set. Reopen the app.");
            }
            let name = crate::accounts::name(&input)?;
            crate::accounts::throttle(dir, &name)?;
            let secret = if name == "owner" {
                vault::key(&input, &salt)?
            } else {
                match crate::accounts::unlock(dir, name.clone(), &input) {
                    Ok((who, key)) => {
                        user = who;
                        key
                    }
                    Err(e) => {
                        crate::accounts::event(dir, &name, "Login failed", "")?;
                        state.retry = Some(Instant::now() + Duration::from_secs(2));
                        return Err(e);
                    }
                }
            };
            let key = Key { salt, key: secret };
            if let Err(err) = key.read(&path, MAGIC) {
                crate::accounts::event(dir, &name, "Login failed", "")?;
                state.retry = Some(Instant::now() + Duration::from_secs(2));
                return Err(err);
            }
            key
        } else {
            if action != "setup" || input["phrase"] != input["confirm"] {
                return Err("Confirm the same password twice.");
            }
            let mut salt = [0; 16];
            SystemRandom::new().fill(&mut salt).map_err(|_| IO)?;
            let key = Key {
                salt,
                key: vault::key(&input, &salt)?,
            };
            let exists = path.try_exists().map_err(|_| IO)?;
            let mut legacy = None;
            let db = if exists {
                // Keep competing SQLite readers and writers out while the original and recovery copy are verified.
                let mut options = File::options();
                options.read(true);
                #[cfg(windows)]
                {
                    use std::os::windows::fs::OpenOptionsExt;
                    options.share_mode(0);
                }
                let mut source = options
                    .open(&path)
                    .map_err(|_| "Close all older Enavue windows before upgrading.")?;
                for suffix in ["-wal", "-shm", "-journal"] {
                    if dir
                        .join(format!("workspace.sqlite3{suffix}"))
                        .try_exists()
                        .map_err(|_| IO)?
                    {
                        return Err(
                            "Close previous versions and finish SQLite recovery before upgrading.",
                        );
                    }
                }
                let len = source.metadata().map_err(|_| IO)?.len();
                if len > vault::LIMIT as u64 {
                    return Err(LARGE);
                }
                let mut db = Connection::open_in_memory().map_err(|_| IO)?;
                db.deserialize_read_exact("main", &mut source, len as usize, false)
                    .map_err(|_| IO)?;
                legacy = Some(source);
                db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA temp_store=MEMORY;")
                    .map_err(|_| IO)?;
                if db
                    .query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
                    .map_err(|_| IO)?
                    != 2
                    || db
                        .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                        .map_err(|_| IO)?
                        != "ok"
                    || !db.table_exists(None, "sync_state").map_err(|_| IO)?
                {
                    return Err("Unsupported workspace. Upgrade through 0.8.0 first.");
                }
                key.snapshot(&db, &dir.join("backups"))?;
                db
            } else {
                Database::open(Path::new(":memory:")).map_err(|_| IO)?.0
            };
            key.publish(&db, &path, MAGIC, exists, legacy)?;
            key
        };
        fs::write(dir.join(".workspace-protected"), b"1").map_err(|_| IO)?;
        let token = uuid::Uuid::new_v4().to_string();
        crate::accounts::event(dir, &user.name, "Signed in", "")?;
        state.active = Some(Unlocked {
            pending: None,
            user,
            key: Arc::new(key),
            last: Instant::now(),
            token: token.clone(),
        });
        Ok(json!(token))
    }
    pub fn run<T>(&self, dir: &Path, op: impl FnOnce(&mut Database) -> Result<T>) -> Result<T> {
        self.checked(dir, None, op)
    }
    pub fn checked<T>(
        &self,
        dir: &Path,
        scope: Option<(Option<&str>, &str, &str)>,
        op: impl FnOnce(&mut Database) -> Result<T>,
    ) -> Result<T> {
        let mut state = self.0.lock().map_err(|_| IO)?;
        Self::expire(&mut state);
        let active = state.active.as_ref().ok_or(LOCKED)?;
        if let Some((token, op, action)) = scope {
            if token.is_some_and(|t| t != active.token) {
                return Err(LOCKED);
            }
            active.user.permit(op, action)?;
        }
        let key = &active.key;
        let _file = lock(dir)?;
        if !active.user.active(dir) || header(dir)? != Some(active.key.salt) {
            return Err(LOCKED);
        }
        let path = dir.join("workspace.sqlite3");
        let mut db = Database(key.read(&path, MAGIC)?, Some((dir.to_owned(), key.clone())));
        let changes = db.0.total_changes();
        let result = op(&mut db)?;
        let mut entry = None;
        if let Some((_, cmd, action)) = scope {
            let label = match cmd {
                "post" if changes != db.0.total_changes() => Some(action),
                "backup" => Some("Backup created"),
                "save_workspace" => Some("Profile saved"),
                "recovery" => match action {
                    "restore" => Some("Backup restored"),
                    "protect" => Some("Encrypted backup"),
                    "configure" => Some("Backup schedule"),
                    _ => None,
                },
                _ => None,
            };
            if let Some(label) = label {
                let target = if cmd == "post" {
                    db.0.query_row(
                        "SELECT target FROM audit ORDER BY version DESC LIMIT 1",
                        [],
                        |row| row.get::<_, String>(0),
                    )
                    .ok()
                    .and_then(|v| uuid::Uuid::parse_str(&v).ok())
                    .map(|v| v.to_string())
                    .unwrap_or_default()
                } else {
                    String::new()
                };
                entry = Some((label, target));
            }
        }
        if changes != db.0.total_changes() {
            key.publish(&db.0, &path, MAGIC, true, None)?;
        }
        if let Some((label, target)) = entry {
            crate::accounts::event(dir, &active.user.name, label, &target).map_err(|_| {
                "Saved, but activity logging failed. Check local storage before continuing."
            })?;
        }
        Ok(result)
    }
}
