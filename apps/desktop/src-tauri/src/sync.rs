//! The immutable audit stream doubles as a transactional outbox. Acknowledging
//! a snapshot advances only through its captured high-water mark.
use crate::{money::Result, recovery, store::Database};
use rusqlite::{
    params,
    types::{Value as Cell, ValueRef},
    Connection,
};
use serde_json::{json, Value};
use std::path::Path;
use uuid::Uuid;
const ERR: &str = "Sync data is invalid or unavailable.";
const STALE: &str = "Workspace changed. Review current records before syncing.";
const TABLES: [&str; 9] = [
    "business", "customer", "item", "document", "line", "payment", "reversal", "series", "audit",
];
fn sql<T>(r: rusqlite::Result<T>) -> Result<T> {
    r.map_err(|_| ERR)
}
fn state(db: &Connection) -> Result<Value> {
    sql(db.query_row("SELECT device,remote,ack,conflict,coalesce((SELECT max(version) FROM audit),0),(SELECT operation FROM audit ORDER BY version DESC LIMIT 1),(SELECT id FROM business) FROM sync_state",[],|r|Ok(json!({"device":r.get::<_,String>(0)?,"expected":r.get::<_,i64>(1)?,"ack":r.get::<_,i64>(2)?,"conflict":r.get::<_,i64>(3)?,"version":r.get::<_,i64>(4)?,"operation":r.get::<_,Option<String>>(5)?,"id":r.get::<_,Option<String>>(6)?}))))
}
fn rows(db: &Connection, table: &str) -> Result<Value> {
    let mut stmt = sql(db.prepare(&format!("SELECT * FROM {table} ORDER BY rowid")))?;
    let width = stmt.column_count();
    let mut query = sql(stmt.query([]))?;
    let mut result = vec![];
    while let Some(r) = sql(query.next())? {
        let mut row = vec![];
        for i in 0..width {
            row.push(match sql(r.get_ref(i))? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(v) => json!(v),
                ValueRef::Text(t) => json!(std::str::from_utf8(t).map_err(|_| ERR)?),
                ValueRef::Blob(b) => json!(b),
                _ => return Err(ERR),
            });
        }
        result.push(Value::Array(row));
    }
    Ok(Value::Array(result))
}
fn stage(data: &Value) -> Result<Database> {
    let mut src = sql(Database::open(Path::new(":memory:")))?;
    let tx = sql(src.0.transaction())?;
    sql(tx.execute_batch(
        "PRAGMA defer_foreign_keys=ON; DROP TRIGGER line_add; DROP TRIGGER payment_limit;",
    ))?;
    for table in TABLES {
        let width = sql(tx.prepare(&format!("SELECT * FROM {table}")))?.column_count();
        let slots = vec!["?"; width].join(",");
        let mut insert = sql(tx.prepare(&format!("INSERT INTO {table} VALUES({slots})")))?;
        for row in data[table].as_array().ok_or(ERR)? {
            let values = row
                .as_array()
                .ok_or(ERR)?
                .iter()
                .enumerate()
                .map(|(i, v)| match v {
                    Value::Null => Ok(Cell::Null),
                    Value::String(s) => Ok(Cell::Text(s.clone())),
                    Value::Number(n) => Ok(Cell::Integer(n.as_i64().ok_or(ERR)?)),
                    Value::Array(_) if table == "audit" && i == 3 => Ok(Cell::Blob(
                        serde_json::from_value(v.clone()).map_err(|_| ERR)?,
                    )),
                    _ => Err(ERR),
                })
                .collect::<Result<Vec<_>>>()?;
            sql(insert.execute(rusqlite::params_from_iter(values)))?;
        }
    }
    let canonical = sql(Database::open(Path::new(":memory:")))?;
    for name in ["line_add", "payment_limit"] {
        let definition: String = sql(canonical.0.query_row(
            "SELECT sql FROM sqlite_schema WHERE name=?1",
            [name],
            |r| r.get(0),
        ))?;
        sql(tx.execute_batch(&definition))?;
    }
    sql(tx.commit())?;
    recovery::validate(&src, &canonical)?;
    Ok(src)
}
pub fn run(db: &mut Database, input: Value) -> Result<Value> {
    if crate::store::is_demo(&db.0) {
        return Err("Cloud sync is disabled in the temporary demo.");
    }
    let action = input["action"].as_str().ok_or(ERR)?;
    if action == "link" {
        sql(db.0.execute(
            "INSERT OR IGNORE INTO sync_state(singleton,device) VALUES(1,?1)",
            [Uuid::new_v4().to_string()],
        ))?;
        return state(&db.0);
    }
    if action == "status"
        && !sql(db
            .0
            .query_row("SELECT EXISTS(SELECT 1 FROM sync_state)", [], |r| {
                r.get::<_, bool>(0)
            }))?
    {
        return Ok(Value::Null);
    }
    if action == "pull" {
        let current = state(&db.0)?;
        let stamp = db.revision()?;
        let remote = input["remote"].as_i64().ok_or(ERR)?;
        if input["state"] != current
            || stamp["version"] != current["version"]
            || input["confirm"] != "REPLACE"
            || remote <= current["expected"].as_i64().ok_or(ERR)?
        {
            return Err(STALE);
        }
        let src = stage(&input["data"])?;
        let id = src.read()?.ok_or(ERR)?.id;
        if input["id"] != id || (!current["id"].is_null() && current["id"] != id) {
            return Err("Choose the same business or use an empty installation.");
        }
        let safety = if db.read()?.is_some() {
            Some(db.backup()?)
        } else {
            None
        };
        let canonical = sql(Database::open(Path::new(":memory:")))?;
        recovery::replace(
            db,
            &src,
            &canonical,
            &stamp,
            Some((current["device"].as_str().ok_or(ERR)?, remote)),
        )?;
        return Ok(json!({"safety":safety}));
    }
    let tx = sql(db
        .0
        .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate))?;
    let mut s = state(&tx)?;
    match action {
        "status" => (),
        "export" => {
            let mut data = json!({});
            for table in TABLES {
                data[table] = rows(&tx, table)?;
            }
            if data.to_string().len() > 18_000_000 {
                return Err("Workspace exceeds the 18 MB synchronization limit.");
            }
            s["data"] = data;
        }
        "ack" | "conflict" => {
            let version = input["version"].as_i64().ok_or(ERR)?;
            let remote = input["remote"].as_i64().ok_or(ERR)?;
            if s["expected"] != input["expected"]
                || s["device"] != input["device"]
                || version > s["version"].as_i64().ok_or(ERR)?
                || remote <= s["expected"].as_i64().ok_or(ERR)?
            {
                return Err(STALE);
            }
            if action == "ack" {
                sql(tx.execute(
                    "UPDATE sync_state SET ack=?1,remote=?2,conflict=0",
                    params![version, remote],
                ))?;
            } else {
                sql(tx.execute("UPDATE sync_state SET conflict=?1", [remote]))?;
            }
            s = state(&tx)?;
        }
        _ => return Err(ERR),
    }
    sql(tx.commit())?;
    Ok(s)
}
