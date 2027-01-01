//! Local grants are separate from portable backups and cloud membership.
use crate::{money::Result, vault};
use ring::{
    aead,
    rand::{SecureRandom, SystemRandom},
};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::path::Path;

const INVALID: &str = "Incorrect username or password.";
const IO: &str = "Local account storage unavailable.";
const DENIED: &str = "Your local role does not allow this action.";
pub(crate) fn db(dir: &Path) -> Result<Connection> {
    let db = Connection::open(dir.join("accounts.sqlite3")).map_err(|_| IO)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS membership(name TEXT PRIMARY KEY, paused INTEGER NOT NULL, epoch INTEGER NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY, at INTEGER NOT NULL DEFAULT(unixepoch()), actor TEXT NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL) STRICT;
 CREATE INDEX IF NOT EXISTS recent_login ON activity(actor,at);
 CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,role TEXT NOT NULL,version TEXT NOT NULL,salt BLOB NOT NULL,nonce BLOB NOT NULL,envelope BLOB NOT NULL) STRICT;").map_err(|_|IO)?;
    Ok(db)
}
type StoredGrant = (String, String, Vec<u8>, Vec<u8>, Vec<u8>);
pub struct User {
    pub name: String,
    pub role: String,
    version: String,
    epoch: i64,
}
impl User {
    pub fn owner() -> Self {
        Self {
            name: "owner".into(),
            role: "Owner".into(),
            version: String::new(),
            epoch: 0,
        }
    }
    pub fn active(&self, dir: &Path) -> bool {
        self.name=="owner"||db(dir).and_then(|c|c.query_row("SELECT EXISTS(SELECT 1 FROM users WHERE name=?1 AND role=?2 AND version=?3 AND coalesce((SELECT epoch FROM membership WHERE name=?1 AND paused=0),-1)=?4)",params![self.name,self.role,self.version,self.epoch],|row|row.get(0)).map_err(|_|IO)).unwrap_or(false)
    }
    pub fn permit(&self, op: &str, action: &str) -> Result<()> {
        let allowed = match op {
            "read_workspace" | "ledger" | "revision" | "estimate" | "open_browser"
            | "save_export" | "export_pdf" => true,
            "save_workspace" | "automation" | "history" => self.role == "Administrator",
            "entitlement" => action == "status",
            "post" => match self.role.as_str() {
                "Accountant" | "Administrator" => matches!(
                    action,
                    "Customer"
                        | "Item"
                        | "Draft"
                        | "Send"
                        | "Accept"
                        | "Reject"
                        | "Convert"
                        | "Issue"
                        | "Void"
                        | "Payment"
                        | "Reverse"
                        | "Import"
                ),
                "Sales" | "Staff" => matches!(
                    action,
                    "Customer"
                        | "Item"
                        | "Draft"
                        | "Send"
                        | "Accept"
                        | "Reject"
                        | "Convert"
                        | "Issue"
                ),
                _ => false,
            },
            _ => false,
        };
        if allowed || self.name == "owner" {
            Ok(())
        } else {
            Err(DENIED)
        }
    }
    pub fn info(&self) -> Value {
        json!({"name":self.name,"role":self.role})
    }
    fn context(&self) -> Vec<u8> {
        serde_json::to_vec(&(
            "Enavue local account v1",
            &self.name,
            &self.role,
            &self.version,
        ))
        .unwrap()
    }
}
pub fn name(input: &Value) -> Result<String> {
    let name = input["username"]
        .as_str()
        .unwrap_or("owner")
        .trim()
        .to_ascii_lowercase();
    if !(3..=32).contains(&name.len())
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err("Use 3 to 32 letters, numbers, dots, hyphens or underscores.");
    }
    Ok(name)
}
fn membership(dir: &Path, name: &str) -> Result<i64> {
    let c = db(dir)?;
    c.execute(
        "INSERT OR IGNORE INTO membership SELECT name,0,0 FROM users WHERE name=?1",
        [name],
    )
    .map_err(|_| IO)?;
    c.query_row(
        "SELECT epoch FROM membership WHERE name=?1 AND paused=0",
        [name],
        |r| r.get(0),
    )
    .map_err(|_| INVALID)
}
pub fn event(dir: &Path, actor: &str, label: &str, target: &str) -> Result<()> {
    db(dir)?
        .execute(
            "INSERT INTO activity(actor,action,subject) VALUES(?1,?2,?3)",
            params![actor, label, target],
        )
        .map_err(|_| IO)?;
    Ok(())
}
pub fn throttle(dir: &Path, name: &str) -> Result<()> {
    let n:i64=db(dir)?.query_row("SELECT count(*) FROM activity WHERE actor=?1 AND action IN ('Login failed','Password change failed') AND at>unixepoch()-60 AND id>coalesce((SELECT max(id) FROM activity WHERE actor=?1 AND action='Signed in'),0)",[name],|r|r.get(0)).map_err(|_|IO)?;
    if n >= 5 {
        return Err("Too many failed attempts. Wait one minute.");
    }
    Ok(())
}
pub fn history(dir: &Path, input: &Value) -> Result<Value> {
    let c = db(dir)?;
    let mut stmt=c.prepare("SELECT id,at,actor,action,subject FROM activity WHERE id<?1 AND instr(lower(actor||' '||action||' '||subject),lower(?2))>0 ORDER BY id DESC LIMIT 51").map_err(|_|IO)?;
    let rows=stmt.query_map(params![input["before"].as_i64().unwrap_or(i64::MAX),input["search"].as_str().unwrap_or("").chars().take(100).collect::<String>()],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"at":r.get::<_,i64>(1)?,"actor":r.get::<_,String>(2)?,"action":r.get::<_,String>(3)?,"subject":r.get::<_,String>(4)?}))).map_err(|_|IO)?;
    Ok(Value::Array(
        rows.collect::<rusqlite::Result<Vec<Value>>>()
            .map_err(|_| IO)?,
    ))
}
pub fn change(dir: &Path, user: &User, input: &Value) -> Result<Value> {
    if user.name == "owner"
        || input["phrase"] != input["confirm"]
        || input["phrase"] == input["current"]
    {
        return Err("Choose a different password and repeat it.");
    }
    let (_, mut raw) = unwrap_key(dir, user.name.clone(), &json!({"phrase":input["current"]}))?;
    let result = manage(
        dir,
        &json!({"action":"password","username":user.name,"role":user.role,"version":user.version,"phrase":input["phrase"]}),
        Some(&raw),
    );
    raw.fill(0);
    result
}
pub fn unlock(dir: &Path, name: String, input: &Value) -> Result<(User, aead::LessSafeKey)> {
    let (user, mut bytes) = unwrap_key(dir, name, input)?;
    let key = vault::workspace_key(&bytes);
    bytes.fill(0);
    Ok((user, key?))
}
fn unwrap_key(dir: &Path, name: String, input: &Value) -> Result<(User, Vec<u8>)> {
    let (role, version, salt, nonce, mut envelope): StoredGrant = db(dir)?
        .query_row(
            "SELECT role,version,salt,nonce,envelope FROM users WHERE name=?1",
            [&name],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(|_| INVALID)?;
    let epoch = membership(dir, &name)?;
    let user = User {
        epoch,
        name,
        role,
        version,
    };
    let raw = vault::key(input, &salt)?
        .open_in_place(
            aead::Nonce::try_assume_unique_for_key(&nonce).map_err(|_| INVALID)?,
            aead::Aad::from(user.context()),
            &mut envelope,
        )
        .map_err(|_| INVALID)?;
    let key = raw.to_vec();
    raw.fill(0);
    Ok((user, key))
}
#[test]
fn stage_one_roles_and_password() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path();
    let user = |role: &str| User {
        name: "member".into(),
        role: role.into(),
        epoch: 0,
        version: String::new(),
    };
    for role in ["Administrator", "Accountant", "Sales", "Staff", "Viewer"] {
        let u = user(role);
        assert_eq!(u.permit("history", "").is_ok(), role == "Administrator");
        assert_eq!(
            u.permit("save_workspace", "").is_ok(),
            role == "Administrator"
        );
        assert_eq!(
            u.permit("post", "Payment").is_ok(),
            matches!(role, "Administrator" | "Accountant")
        );
        assert_eq!(u.permit("post", "Draft").is_ok(), role != "Viewer");
        assert!(u.permit("manage", "").is_err());
        assert!(u.permit("recovery", "").is_err());
    }
    let old = uuid::Uuid::new_v4().to_string();
    let new = uuid::Uuid::new_v4().to_string();
    manage(
        dir,
        &json!({"action":"account","username":"member","role":"Staff","phrase":old}),
        Some(&[7; 32]),
    )
    .unwrap();
    let (u, _) = unlock(dir, "member".into(), &json!({"phrase":old})).unwrap();
    change(dir, &u, &json!({"current":old,"phrase":new,"confirm":new})).unwrap();
    assert!(!u.active(dir));
    assert!(unlock(dir, "member".into(), &json!({"phrase":old})).is_err());
    let (fresh, key) = unwrap_key(dir, "member".into(), &json!({"phrase":new})).unwrap();
    assert_eq!(key, [7; 32]);
    assert!(fresh.active(dir));
    for _ in 0..5 {
        event(dir, "member", "Login failed", "").unwrap();
    }
    assert!(throttle(dir, "member").is_err());
    assert!(throttle(dir, "owner").is_ok());
}
pub fn manage(dir: &Path, input: &Value, raw: Option<&[u8]>) -> Result<Value> {
    let mut conn = db(dir)?;
    conn.execute(
        "INSERT OR IGNORE INTO membership SELECT name,0,0 FROM users",
        [],
    )
    .map_err(|_| IO)?;
    let c = conn.transaction().map_err(|_| IO)?;
    let operation = input["action"].as_str().ok_or(DENIED)?;
    if operation != "users" {
        let name = name(input)?;
        if name == "owner" {
            return Err("The owner account is reserved.");
        }
        let previous = input["version"].as_str().unwrap_or("");
        if matches!(operation, "suspend" | "resume") {
            let paused = operation == "suspend";
            if c.execute("UPDATE membership SET paused=?1,epoch=epoch+1 WHERE name=?2 AND paused<>?1 AND EXISTS(SELECT 1 FROM users WHERE name=?2 AND version=?3)",params![paused,name,previous]).map_err(|_|IO)?!=1{return Err("Account changed. Refresh the list.")}
        } else if operation == "remove" {
            c.execute("DELETE FROM membership WHERE name=?1", [&name])
                .map_err(|_| IO)?;
            if c.execute(
                "DELETE FROM users WHERE name=?1 AND version=?2",
                params![name, previous],
            )
            .map_err(|_| IO)?
                != 1
            {
                return Err("Account changed. Refresh the list.");
            }
        } else {
            let role = input["role"]
                .as_str()
                .filter(|r| {
                    matches!(
                        *r,
                        "Accountant" | "Sales" | "Viewer" | "Administrator" | "Staff"
                    )
                })
                .ok_or(DENIED)?
                .to_owned();
            let user = User {
                name,
                role,
                epoch: 0,
                version: uuid::Uuid::new_v4().to_string(),
            };
            let mut salt = [0; 16];
            let mut nonce = [0; 12];
            let rng = SystemRandom::new();
            rng.fill(&mut salt).map_err(|_| IO)?;
            rng.fill(&mut nonce).map_err(|_| IO)?;
            let mut envelope = raw.ok_or(DENIED)?.to_vec();
            vault::key(input, &salt)?
                .seal_in_place_append_tag(
                    aead::Nonce::assume_unique_for_key(nonce),
                    aead::Aad::from(user.context()),
                    &mut envelope,
                )
                .map_err(|_| IO)?;
            let args = params![
                user.name,
                user.role,
                user.version,
                salt,
                nonce,
                envelope,
                previous
            ];
            let sql = if previous.is_empty() {
                "INSERT OR IGNORE INTO users SELECT ?1,?2,?3,?4,?5,?6 WHERE ?7=''"
            } else {
                "UPDATE users SET role=?2,version=?3,salt=?4,nonce=?5,envelope=?6 WHERE name=?1 AND version=?7"
            };
            c.execute(
                "INSERT OR IGNORE INTO membership VALUES(?1,0,0)",
                [&user.name],
            )
            .map_err(|_| IO)?;
            if c.execute(sql, args).map_err(|_| IO)? != 1 {
                return Err("Username taken or account changed. Refresh the list.");
            }
        }
    }
    if operation != "users" {
        let label = match operation {
            "suspend" => "Account suspended",
            "resume" => "Account resumed",
            "remove" => "Account removed",
            "password" => "Password changed",
            _ if input["version"].as_str().unwrap_or("").is_empty() => "Account created",
            _ => "Access updated",
        };
        let target = name(input)?;
        let actor = if operation == "password" {
            target.as_str()
        } else {
            "owner"
        };
        c.execute(
            "INSERT INTO activity(actor,action,subject) VALUES(?1,?2,?3)",
            params![
                actor,
                label,
                format!(
                    "{} {}",
                    target,
                    input["role"]
                        .as_str()
                        .filter(|_| matches!(operation, "account" | "password"))
                        .unwrap_or("")
                )
            ],
        )
        .map_err(|_| IO)?;
    }
    c.commit().map_err(|_| IO)?;
    if operation == "password" {
        return Ok(json!(true));
    }
    let mut stmt = conn
        .prepare("SELECT name,role,version,coalesce(paused,0),length(envelope)=0 FROM users LEFT JOIN membership USING(name) ORDER BY name")
        .map_err(|_| IO)?;
    let rows=stmt.query_map([],|r|Ok(json!({"name":r.get::<_,String>(0)?,"role":r.get::<_,String>(1)?,"version":r.get::<_,String>(2)?,"paused":r.get::<_,bool>(3)?,"reset":r.get::<_,bool>(4)?}))).map_err(|_|IO)?;
    Ok(Value::Array(
        rows.collect::<rusqlite::Result<Vec<Value>>>()
            .map_err(|_| IO)?,
    ))
}
