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
fn db(dir: &Path) -> Result<Connection> {
    let db = Connection::open(dir.join("accounts.sqlite3")).map_err(|_| IO)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,role TEXT NOT NULL,version TEXT NOT NULL,salt BLOB NOT NULL,nonce BLOB NOT NULL,envelope BLOB NOT NULL) STRICT;").map_err(|_|IO)?;
    Ok(db)
}
type StoredGrant = (String, String, Vec<u8>, Vec<u8>, Vec<u8>);
pub struct User {
    pub name: String,
    pub role: String,
    version: String,
}
impl User {
    pub fn owner() -> Self {
        Self {
            name: "owner".into(),
            role: "Owner".into(),
            version: String::new(),
        }
    }
    pub fn active(&self, dir: &Path) -> bool {
        self.name=="owner"||db(dir).and_then(|c|c.query_row("SELECT EXISTS(SELECT 1 FROM users WHERE name=?1 AND role=?2 AND version=?3)",params![self.name,self.role,self.version],|row|row.get(0)).map_err(|_|IO)).unwrap_or(false)
    }
    pub fn permit(&self, op: &str, action: &str) -> Result<()> {
        let allowed = match op {
            "read_workspace" | "ledger" | "revision" | "estimate" | "open_browser"
            | "save_export" | "export_pdf" => true,
            "entitlement" => action == "status",
            "post" => match self.role.as_str() {
                "Accountant" => matches!(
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
                "Sales" => matches!(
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
pub fn unlock(dir: &Path, name: String, input: &Value) -> Result<(User, aead::LessSafeKey)> {
    let (role, version, salt, nonce, mut envelope): StoredGrant = db(dir)?
        .query_row(
            "SELECT role,version,salt,nonce,envelope FROM users WHERE name=?1",
            [&name],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )
        .map_err(|_| INVALID)?;
    let user = User {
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
    let key = vault::workspace_key(raw)?;
    raw.fill(0);
    Ok((user, key))
}
pub fn manage(dir: &Path, input: &Value, raw: Option<&[u8]>) -> Result<Value> {
    let c = db(dir)?;
    let operation = input["action"].as_str().ok_or(DENIED)?;
    if operation != "users" {
        let name = name(input)?;
        if name == "owner" {
            return Err("The owner account is reserved.");
        }
        let previous = input["version"].as_str().unwrap_or("");
        if operation == "remove" {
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
                .filter(|r| matches!(*r, "Accountant" | "Sales" | "Viewer"))
                .ok_or(DENIED)?
                .to_owned();
            let user = User {
                name,
                role,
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
            if c.execute(sql, args).map_err(|_| IO)? != 1 {
                return Err("Username taken or account changed. Refresh the list.");
            }
        }
    }
    let mut stmt = c
        .prepare("SELECT name,role,version FROM users ORDER BY name")
        .map_err(|_| IO)?;
    let rows=stmt.query_map([],|r|Ok(json!({"name":r.get::<_,String>(0)?,"role":r.get::<_,String>(1)?,"version":r.get::<_,String>(2)?}))).map_err(|_|IO)?;
    Ok(Value::Array(
        rows.collect::<rusqlite::Result<Vec<Value>>>()
            .map_err(|_| IO)?,
    ))
}
