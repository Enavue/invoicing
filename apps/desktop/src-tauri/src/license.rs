//! Local entitlements are separate from the restorable business database.
use crate::money::Result;
use base64::prelude::*;
use ring::signature::{UnparsedPublicKey, ECDSA_P256_SHA256_FIXED};
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;
const INVALID: &str = "Invalid license signature or device. Check your activation.";
const STORAGE: &str = "License storage unavailable.";
#[derive(Deserialize)]
struct Ticket {
    installation: String,
    subscription: String,
    plan: String,
    issued: i64,
    expires: i64,
    refresh: i64,
    grace: i64,
}
fn verify(token: &str, device: &str, key: &[u8], now: i64) -> Result<Ticket> {
    if token.len() > 4096 {
        return Err(INVALID);
    }
    let (payload, signature) = token.split_once('.').ok_or(INVALID)?;
    let bytes = BASE64_URL_SAFE_NO_PAD
        .decode(payload)
        .map_err(|_| INVALID)?;
    let sig = BASE64_URL_SAFE_NO_PAD
        .decode(signature)
        .map_err(|_| INVALID)?;
    UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, key)
        .verify(&bytes, &sig)
        .map_err(|_| INVALID)?;
    let t: Ticket = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if t.installation != device
        || !matches!(t.plan.as_str(), "Professional" | "Business")
        || t.issued > now + 300
        || t.refresh > t.expires
        || t.refresh <= t.issued
        || t.grace < t.refresh
        || t.grace - t.refresh > 604800
    {
        return Err(INVALID);
    }
    Ok(t)
}
fn phase(t: &Ticket, now: i64) -> &'static str {
    if now < t.refresh {
        "Active"
    } else if now < t.grace {
        "Grace"
    } else if now >= t.expires {
        "Expired"
    } else {
        "Refresh required"
    }
}
fn sql<T>(r: rusqlite::Result<T>) -> Result<T> {
    r.map_err(|_| STORAGE)
}
pub fn command(dir: &Path, input: Value) -> Result<Value> {
    std::fs::create_dir_all(dir).map_err(|_| STORAGE)?;
    let mut c = sql(Connection::open(dir.join("license.sqlite3")))?;
    sql(c.execute_batch("PRAGMA trusted_schema=OFF; CREATE TABLE IF NOT EXISTS entitlement(id INTEGER PRIMARY KEY CHECK(id=1),installation TEXT NOT NULL,token TEXT NOT NULL,seen INTEGER NOT NULL) STRICT;"))?;
    let tx = sql(c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate))?;
    sql(tx.execute(
        "INSERT OR IGNORE INTO entitlement VALUES(1,?1,'',0)",
        [Uuid::new_v4().to_string()],
    ))?;
    let (device, mut token, seen): (String, String, i64) = sql(tx.query_row(
        "SELECT installation,token,seen FROM entitlement",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    ))?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| INVALID)?
        .as_secs() as i64;
    let key = BASE64_STANDARD
        .decode(include_str!("../issuer.pub").trim())
        .map_err(|_| INVALID)?;
    let mut status = "Included";
    match input["action"].as_str() {
        Some("install") => {
            let new = input["token"].as_str().ok_or(INVALID)?;
            let t = verify(new, &device, &key, now)?;
            if t.refresh <= now || t.issued + 300 < seen {
                return Err("Activation is stale or the clock has changed.");
            }
            token = new.into();
        }
        Some("clear") => token.clear(),
        Some("status") => (),
        _ => return Err(INVALID),
    }
    let mut result = json!({"device":device,"plan":"Starter"});
    if !token.is_empty() {
        if now + 300 < seen {
            status = "Check clock"
        } else if let Ok(t) = verify(&token, &device, &key, now) {
            status = phase(&t, now);
            if matches!(status, "Active" | "Grace") {
                result["plan"] = json!(t.plan)
            }
            if status == "Active" && t.plan == "Business" {
                result["token"] = json!(token)
            }
            result["subscription"] = json!(t.subscription);
            result["expires"] = json!(t.expires);
            result["refresh"] = json!(t.refresh);
            result["grace"] = json!(t.grace);
        } else {
            status = "Invalid"
        }
    }
    result["status"] = json!(status);
    if input["action"] != "status" || (!token.is_empty() && now > seen + 60) {
        sql(tx.execute(
            "UPDATE entitlement SET token=?1,seen=max(seen,?2)",
            rusqlite::params![token, now],
        ))?;
    }
    sql(tx.commit())?;
    Ok(result)
}
pub fn paid(dir: &Path) -> bool {
    command(dir, json!({"action":"status"})).is_ok_and(|s| s["plan"] != "Starter")
}
pub fn guard(dir: &Path, command_name: &str, value: &Value) -> Result<()> {
    match command_name {
        "post" if value["action"] == "Import" && !paid(dir) => {
            Err("Bulk import requires Professional or Business.")
        }
        "recovery"
            if value["action"] == "configure"
                && value["hours"].as_i64().unwrap_or(0) > 0
                && !paid(dir) =>
        {
            Err("Automatic backups require Professional or Business.")
        }
        "sync_workspace"
            if value["action"] == "export"
                && command(dir, json!({"action":"status"}))?["plan"] != "Business" =>
        {
            Err("Business activation required to publish.")
        }
        _ => Ok(()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use ring::{
        rand::SystemRandom,
        signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_FIXED_SIGNING},
    };
    #[test]
    fn signed_ticket_is_bound_and_expires() {
        let rng = SystemRandom::new();
        let alg = &ECDSA_P256_SHA256_FIXED_SIGNING;
        let pk = EcdsaKeyPair::generate_pkcs8(alg, &rng).unwrap();
        let pair = EcdsaKeyPair::from_pkcs8(alg, pk.as_ref(), &rng).unwrap();
        let bytes=serde_json::to_vec(&json!({"installation":"a","subscription":"test","plan":"Business","issued":100,"refresh":200,"expires":250,"grace":300})).unwrap();
        let sig = pair.sign(&rng, &bytes).unwrap();
        let token = format!(
            "{}.{}",
            BASE64_URL_SAFE_NO_PAD.encode(&bytes),
            BASE64_URL_SAFE_NO_PAD.encode(sig.as_ref())
        );
        let key = pair.public_key().as_ref();
        let t = verify(&token, "a", key, 100).unwrap();
        assert_eq!(phase(&t, 199), "Active");
        assert_eq!(phase(&t, 200), "Grace");
        assert_eq!(phase(&t, 300), "Expired");
        assert!(verify(&token, "b", key, 100).is_err());
        assert!(verify(&format!("a{token}"), "a", key, 100).is_err());
    }
    #[test]
    fn starter_keeps_access() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        assert!(guard(dir, "post", &json!({"action":"Import"})).is_err());
        assert!(guard(dir, "recovery", &json!({"action":"configure","hours":24})).is_err());
        assert!(guard(dir, "sync_workspace", &json!({"action":"export"})).is_err());
        for op in ["Invoice", "Payment", "Customer"] {
            assert!(guard(dir, "post", &json!({"action":op})).is_ok());
        }
        assert!(guard(dir, "recovery", &json!({"action":"restore"})).is_ok());
        assert!(command(dir, json!({"action":"install","token":"invalid"})).is_err());
    }
}
