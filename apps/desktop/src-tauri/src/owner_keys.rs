//! Owner recovery is local. Only the encrypted grant persists.
//! Callers hold the session mutex and workspace.lock in that order.
use super::*;
use crate::accounts;
use base64::prelude::*;
use rusqlite::{params, OptionalExtension};

const BAD: &str = "Recovery code unavailable or incorrect. Use this workspace's current code.";
const META: &str = "Cannot access local key settings.";
fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new().fill(&mut bytes).map_err(|_| IO)?;
    Ok(bytes)
}
fn metadata(dir: &Path) -> Result<Connection> {
    let c = accounts::db(dir)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS owner_recovery(id INTEGER PRIMARY KEY CHECK(id=1),salt BLOB NOT NULL,grant_data BLOB NOT NULL) STRICT;").map_err(|_|META)?;
    Ok(c)
}
fn lookup(c: &Connection, salt: &[u8]) -> Result<Option<Vec<u8>>> {
    c.query_row(
        "SELECT grant_data FROM owner_recovery WHERE id=1 AND salt=?1",
        [salt],
        |r| r.get(0),
    )
    .optional()
    .map_err(|_| META)
}
fn unwrap(code: &str, salt: &[u8], grant: &[u8]) -> Result<[u8; 32]> {
    if grant.len() != 60 {
        return Err(BAD);
    }
    let mut secret = BASE64_URL_SAFE_NO_PAD
        .decode(code.trim())
        .map_err(|_| BAD)?;
    let key = vault::workspace_key(&secret).map_err(|_| BAD)?;
    secret.fill(0);
    let mut data = grant[12..].to_vec();
    let plain = key
        .open_in_place(
            aead::Nonce::try_assume_unique_for_key(&grant[..12]).map_err(|_| BAD)?,
            aead::Aad::from(salt),
            &mut data,
        )
        .map_err(|_| BAD)?;
    let raw = (&*plain).try_into().map_err(|_| BAD);
    plain.fill(0);
    raw
}
fn wrap(raw: &[u8], salt: &[u8]) -> Result<(String, Vec<u8>)> {
    let mut secret = random::<32>()?;
    let code = BASE64_URL_SAFE_NO_PAD.encode(secret);
    let key = vault::workspace_key(&secret)?;
    secret.fill(0);
    let nonce = random::<12>()?;
    let mut data = raw.to_vec();
    key.seal_in_place_append_tag(
        aead::Nonce::assume_unique_for_key(nonce),
        aead::Aad::from(salt),
        &mut data,
    )
    .map_err(|_| IO)?;
    let mut grant = nonce.to_vec();
    grant.extend(data);
    Ok((code, grant))
}
#[test]
fn owner_rotation_and_recovery() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let first = Session::default();
    let second = Session::default();
    let guest = Session::default();
    let password = || uuid::Uuid::new_v4().to_string();
    let old = password();
    let next = password();
    let last = password();
    let staff = password();
    let call = |s: &Session, data: Value| s.command(dir, data, None);
    let login = |s: &Session, p: &str| call(s, json!({"action":"login","phrase":p}));
    call(&first, json!({"action":"setup","phrase":old,"confirm":old})).unwrap();
    first
        .run(dir, |db| {
            db.save(
                serde_json::from_value(json!({"name":"Key check","currency":"EUR","revision":0}))
                    .unwrap(),
            )
        })
        .unwrap();
    let token = login(&second, &old).unwrap();
    call(&first,json!({"action":"account","username":"staff","role":"Administrator","phrase":staff,"ownerPassword":old})).unwrap();
    call(
        &guest,
        json!({"action":"login","username":"staff","phrase":staff}),
    )
    .unwrap();
    let generate = json!({"action":"generateCode","current":old});
    assert!(call(&guest, generate.clone()).is_err());
    assert!(second
        .command(dir, generate.clone(), Some("wrong"))
        .is_err());
    let code = call(&first, generate.clone()).unwrap();
    let status = || call(&first, json!({"action":"keyStatus"})).unwrap()["enabled"] == true;
    assert!(!status());
    assert!(call(&first, json!({"action":"activateCode","code":"bad"})).is_err());
    call(&first, json!({"action":"activateCode","code":code})).unwrap();
    assert!(status());
    call(&first, json!({"action":"disableCode","current":old})).unwrap();
    assert!(!status());
    let fresh = call(&first, generate).unwrap();
    call(&first, json!({"action":"activateCode","code":fresh})).unwrap();
    let path = dir.join("workspace.sqlite3");
    let bytes = fs::read(&path).unwrap();
    let recover = |c: &Value| {
        call(
            &Session::default(),
            json!({"action":"recoverOwner","phrase":next,"confirm":next,"ack":true,"code":c}),
        )
    };
    assert!(recover(&code).is_err());
    let folder = dir.join("backups");
    fs::write(&folder, b"blocked").unwrap();
    assert!(recover(&fresh).is_err());
    assert_eq!(fs::read(&path).unwrap(), bytes);
    fs::remove_file(&folder).unwrap();
    assert!(status());
    recover(&fresh).unwrap();
    assert_ne!(fs::read(&path).unwrap(), bytes);
    assert!(recover(&fresh).is_err());
    assert!(first.permit(dir, None, "ledger", "").is_err());
    assert!(second.permit(dir, token.as_str(), "backup", "").is_err());
    assert!(guest.run(dir, |db| db.read()).is_err());
    assert!(login(&Session::default(), &old).is_err());
    login(&first, &next).unwrap();
    assert!(!status());
    let users = call(&first, json!({"action":"users"})).unwrap();
    assert_eq!(users[0]["reset"], true);
    let saved = fs::read_dir(&folder)
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert!(vault::open(&saved, &json!({"phrase":old})).is_ok());
    assert!(vault::open(&saved, &json!({"phrase":next})).is_err());
    let change = |current: &str, p: &str| {
        call(
            &first,
            json!({"action":"rotateOwner","current":current,"phrase":p,"confirm":p,"ack":true}),
        )
    };
    assert!(change(&old, &last).is_err());
    assert!(change(&next, &next).is_err());
    change(&next, &last).unwrap();
    login(&second, &last).unwrap();
    assert_eq!(
        second.run(dir, |db| Ok(json!(db.read()?))).unwrap()["name"],
        "Key check"
    );
    let log = accounts::history(dir, &json!({})).unwrap().to_string();
    assert!(!log.contains(&last) && !log.contains(fresh.as_str().unwrap()));
}

pub(super) fn handle(
    state: &mut State,
    dir: &Path,
    input: &Value,
    action: &str,
    authorized: bool,
) -> Result<Value> {
    let recover = action == "recoverOwner";
    if !recover && (!authorized || state.active.as_ref().is_none_or(|s| s.user.name != "owner")) {
        return Err(LOCKED);
    }
    let _file = lock(dir)?;
    let salt = header(dir)?.ok_or(LOCKED)?;
    if !recover && state.active.as_ref().is_none_or(|s| s.key.salt != salt) {
        return Err(LOCKED);
    }
    let mut c = metadata(dir)?;
    let code = input["code"].as_str().unwrap_or("");
    let path = dir.join("workspace.sqlite3");
    match action {
        "keyStatus" => return Ok(json!({"enabled":lookup(&c,&salt)?.is_some()})),
        "activateCode" => {
            let s = state.active.as_mut().ok_or(LOCKED)?;
            let pending = s.pending.as_ref().ok_or("Generate a new code first.")?;
            let mut raw = unwrap(code, &salt, pending)?;
            let key = Key {
                salt,
                key: vault::workspace_key(&raw)?,
            };
            raw.fill(0);
            key.read(&path, MAGIC)?;
            c.execute(
                "INSERT OR REPLACE INTO owner_recovery VALUES(1,?1,?2)",
                params![salt, pending],
            )
            .map_err(|_| META)?;
            s.pending = None;
            accounts::event(dir, "owner", "Recovery code enabled", "")?;
            return Ok(json!(true));
        }
        _ => (),
    }
    accounts::throttle(dir, "owner")?;
    let source = if recover {
        lookup(&c, &salt)?
            .ok_or(BAD)
            .and_then(|grant| unwrap(code, &salt, &grant))
    } else {
        vault::derive(&json!({"phrase":input["current"]}), &salt)
    };
    let mut raw = source.inspect_err(|_| {
        let _ = accounts::event(dir, "owner", "Password change failed", "");
    })?;
    let old = Key {
        salt,
        key: vault::workspace_key(&raw)?,
    };
    let db = match old.read(&path, MAGIC) {
        Ok(db) => db,
        Err(_) => {
            raw.fill(0);
            accounts::event(dir, "owner", "Password change failed", "")?;
            return Err("Cannot verify the current owner credentials or workspace.");
        }
    };
    if action == "generateCode" {
        let (text, grant) = wrap(&raw, &salt)?;
        raw.fill(0);
        state.active.as_mut().ok_or(LOCKED)?.pending = Some(grant);
        return Ok(json!(text));
    }
    raw.fill(0);
    if action == "disableCode" {
        c.execute("DELETE FROM owner_recovery", [])
            .map_err(|_| META)?;
        state.active.as_mut().ok_or(LOCKED)?.pending = None;
        accounts::event(dir, "owner", "Recovery disabled", "")?;
        return Ok(json!(true));
    }
    if !matches!(action, "rotateOwner" | "recoverOwner")
        || input["phrase"] != input["confirm"]
        || input["ack"] != true
    {
        return Err("Confirm the new password and acknowledge the key change.");
    }
    let check = Key {
        salt,
        key: vault::key(input, &salt)?,
    };
    if check.read(&path, MAGIC).is_ok() {
        return Err("Choose a different owner password.");
    }
    let next_salt = random::<16>()?;
    let next = Key {
        salt: next_salt,
        key: vault::key(input, &next_salt)?,
    };
    // Make the old snapshot recoverable with its original password. Never publish
    // the new database until its complete encrypted image has passed verification.
    old.snapshot(&db, &dir.join("backups"))?;
    let tx = c.transaction().map_err(|_| META)?;
    tx.execute("DELETE FROM owner_recovery", [])
        .map_err(|_| META)?;
    tx.execute("UPDATE users SET envelope=X''", [])
        .map_err(|_| META)?;
    tx.execute(
        "INSERT INTO activity(actor,action,subject) VALUES('owner',?1,'')",
        [if recover {
            "Owner recovered"
        } else {
            "Workspace key rotated"
        }],
    )
    .map_err(|_| META)?;
    next.publish(&db, &path, MAGIC, true, None)?;
    state.active = None;
    // The new header invalidates old grants even if metadata commit fails.
    tx.commit().map_err(|_|"Password changed. Sign in with the new password and reset staff access. Account metadata could not be updated.")?;
    Ok(json!(true))
}
