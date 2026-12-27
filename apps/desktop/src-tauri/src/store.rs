use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::path::Path;
use uuid::Uuid;

pub struct Database(
    pub(crate) Connection,
    pub(crate) Option<(std::path::PathBuf, std::sync::Arc<crate::access::Key>)>,
);

#[derive(Debug, Serialize, PartialEq)]
pub struct Profile {
    #[serde(skip_serializing_if = "Option::is_none")]
    demo: Option<bool>,
    pub(crate) id: String,
    name: String,
    currency: String,
    revision: i64,
    pub(crate) settings: serde_json::Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Save {
    name: String,
    currency: String,
    revision: i64,
    #[serde(default)]
    settings: Option<serde_json::Value>,
}

pub fn is_demo(db: &Connection) -> bool {
    db.path()
        .and_then(|s| Path::new(s).parent())
        .and_then(Path::file_name)
        .is_some_and(|s| s.to_string_lossy().starts_with("EnavueDemo-"))
}

fn profile(db: &Connection) -> rusqlite::Result<Option<Profile>> {
    db.query_row(
        "SELECT id,name,currency,revision,settings FROM business WHERE singleton=1",
        [],
        |r| {
            Ok(Profile {
                demo: is_demo(db).then_some(true),
                id: r.get(0)?,
                name: r.get(1)?,
                currency: r.get(2)?,
                revision: r.get(3)?,
                settings: serde_json::from_str(&r.get::<_, String>(4)?)
                    .map_err(|_| rusqlite::Error::InvalidQuery)?,
            })
        },
    )
    .optional()
}

fn storage_error(_: rusqlite::Error) -> &'static str {
    "STORAGE"
}

impl Database {
    pub fn backup(&self) -> Result<String, &'static str> {
        let folder = crate::recovery::destination(self)?;
        self.snapshot(&folder)
    }
    pub(crate) fn snapshot(&self, folder: &Path) -> Result<String, &'static str> {
        if let Some((_, key)) = &self.1 {
            return key.snapshot(&self.0, folder);
        }
        std::fs::create_dir_all(folder).map_err(|_| "Cannot create local backup folder.")?;
        let stamp: String = self
            .0
            .query_row(
                "SELECT strftime('%Y%m%d-%H%M%S','now','localtime')",
                [],
                |r| r.get(0),
            )
            .map_err(storage_error)?;
        let name = format!("Enavue-{}-{}", stamp, Uuid::new_v4());
        let staged = folder.join(format!("{name}.partial"));
        let path = folder.join(format!("{name}.sqlite3"));
        self.0
            .execute("VACUUM INTO ?1", [staged.to_string_lossy().as_ref()])
            .map_err(|_| "Backup failed. Check the available disk space.")?;
        {
            let check =
                Connection::open_with_flags(&staged, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(storage_error)?;
            if check
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .map_err(storage_error)?
                != "ok"
                || check
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)",
                        [],
                        |r| r.get::<_, bool>(0),
                    )
                    .map_err(storage_error)?
                || profile(&check).map_err(storage_error)?.is_none()
            {
                return Err("Backup could not be validated.");
            }
        }
        std::fs::rename(&staged, &path).map_err(|_| "Cannot finalize backup.")?;
        Ok(path.to_string_lossy().into_owned())
    }
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let mut db = Connection::open(path)?;
        db.pragma_update(None, "foreign_keys", true)?;
        db.pragma_update(None, "trusted_schema", false)?;
        let current = db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?;
        // Existing v2 databases may predate the optional sync table.
        if current == 2 && db.table_exists(None, "sync_state")? {
            profile(&db)?;
            return Ok(Self(db, None));
        }
        if current == 1 {
            let backup = path.with_file_name(format!("before-v2-{}.sqlite3", Uuid::new_v4()));
            db.execute("VACUUM INTO ?1", [backup.to_string_lossy().as_ref()])?;
            let check =
                Connection::open_with_flags(backup, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            if check.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))? != "ok" {
                return Err(rusqlite::Error::InvalidQuery);
            }
        }
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let version = tx.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?;
        match version {
            0 => tx.execute_batch(include_str!("../migrations/001_workspace.sql"))?,
            1 | 2 => (),
            _ => return Err(rusqlite::Error::InvalidQuery),
        }
        if version < 2 {
            tx.execute_batch(include_str!("../migrations/002_sales.sql"))?;
        }
        tx.execute_batch("CREATE TABLE IF NOT EXISTS sync_state(singleton INTEGER PRIMARY KEY CHECK(singleton=1),device TEXT NOT NULL, remote INTEGER NOT NULL DEFAULT 0, ack INTEGER NOT NULL DEFAULT 0, conflict INTEGER NOT NULL DEFAULT 0) STRICT;")?;
        profile(&tx)?;
        tx.commit()?;
        Ok(Self(db, None))
    }

    pub fn read(&self) -> Result<Option<Profile>, &'static str> {
        profile(&self.0).map_err(storage_error)
    }

    pub fn save(&mut self, input: Save) -> Result<Profile, &'static str> {
        let name = input.name.trim();
        if name.is_empty()
            || name.chars().count() > 100
            || input.name.chars().any(char::is_control)
            || !matches!(
                input.currency.as_str(),
                "PKR" | "USD" | "EUR" | "GBP" | "AED" | "SAR"
            )
            || input.revision < 0
        {
            return Err("INVALID");
        }
        let tx = self
            .0
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(storage_error)?;
        if let Some(s) = &input.settings {
            crate::sales::settings(s)?;
        }
        if tx.query_row("SELECT EXISTS(SELECT 1 FROM business WHERE currency<>?1) AND (EXISTS(SELECT 1 FROM document) OR EXISTS(SELECT 1 FROM item))",[&input.currency],|r|r.get::<_,bool>(0)).map_err(storage_error)?{return Err("Currency is locked after adding items or documents.");}
        let changed = if input.revision == 0 {
            tx.execute(
                "INSERT INTO business(singleton,id,name,currency,revision)
                 VALUES(1,?1,?2,?3,1) ON CONFLICT(singleton) DO NOTHING",
                params![Uuid::new_v4().to_string(), name, input.currency],
            )
        } else {
            tx.execute(
                "UPDATE business SET name=?1,currency=?2,revision=revision+1,
                 updated_at=CURRENT_TIMESTAMP WHERE singleton=1 AND revision=?3",
                params![name, input.currency, input.revision],
            )
        }
        .map_err(storage_error)?;
        if changed != 1 {
            return Err("CONFLICT");
        }
        if let Some(s) = input.settings {
            tx.execute("UPDATE business SET settings=?1", [s.to_string()])
                .map_err(storage_error)?;
        }
        let result = profile(&tx).map_err(storage_error)?.ok_or("STORAGE")?;
        tx.execute("INSERT INTO audit(business,operation,digest,action,target) VALUES(?1,?2,X'','Profile saved',?1)",params![result.id,Uuid::new_v4().to_string()]).map_err(storage_error)?;
        tx.commit().map_err(storage_error)?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn input(name: &str, revision: i64) -> Save {
        Save {
            name: name.into(),
            currency: "PKR".into(),
            settings: None,
            revision,
        }
    }
    #[test]
    fn migration_and_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.sqlite3");
        let mut db = Database::open(&path).unwrap();
        assert_eq!(db.read().unwrap(), None);
        let p = db.save(input("  O'Brien & Co  ", 0)).unwrap();
        assert_eq!(p.name, "O'Brien & Co");
        drop(db);
        let reopened = Database::open(&path).unwrap();
        assert_eq!(reopened.read().unwrap(), Some(p));
    }
    #[test]
    fn stale_writes_do_not_replace_data() {
        let mut db = Database::open(Path::new(":memory:")).unwrap();
        let first = db.save(input("Alpha", 0)).unwrap();
        assert_eq!(db.save(input("Beta", 0)), Err("CONFLICT"));
        let latest = db.save(input("Gamma", 1)).unwrap();
        assert_eq!(latest.id, first.id);
        assert_eq!(db.save(input("Stale", 1)), Err("CONFLICT"));
        assert_eq!(db.read().unwrap(), Some(latest));
    }
    #[test]
    fn validate_before_write() {
        let mut db = Database::open(Path::new(":memory:")).unwrap();
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!(
            "../../../../packages/contracts/workspace.json"
        ))
        .unwrap();
        for v in cases {
            let request: Save = serde_json::from_value(v["input"].clone()).unwrap();
            assert_eq!(db.save(request).is_ok(), v["valid"].as_bool().unwrap());
        }
    }
    #[test]
    fn second_connection_cannot_overwrite_an_edit() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.db");
        let mut first = Database::open(&path).unwrap();
        let mut second = Database::open(&path).unwrap();
        let original = first.save(input("Studio", 0)).unwrap();
        let before = second.read().unwrap().unwrap();
        let updated = first.save(input("Studio Ltd", original.revision)).unwrap();
        assert_eq!(second.save(input("Old", before.revision)), Err("CONFLICT"));
        assert_eq!(second.read().unwrap(), Some(updated));
    }

    #[test]
    fn migration_failure_preserves_existing_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("old.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE business(original TEXT); INSERT INTO business VALUES('keep');",
        )
        .unwrap();
        assert!(Database::open(&path).is_err());
        let value: String = conn
            .query_row("SELECT original FROM business", [], |r| r.get(0))
            .unwrap();
        assert_eq!(value, "keep");
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 0);
    }

    #[test]
    fn current_workspace_can_open_during_a_reserved_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.db");
        let mut writer = Database::open(&path).unwrap();
        let original = writer.save(input("Studio", 0)).unwrap();
        writer
            .0
            .execute_batch("BEGIN IMMEDIATE; UPDATE business SET name='Pending';")
            .unwrap();
        assert_eq!(
            Database::open(&path).unwrap().read().unwrap(),
            Some(original)
        );
        writer
            .0
            .execute_batch("ROLLBACK; DROP TABLE sync_state;")
            .unwrap();
        assert!(Database::open(&path)
            .unwrap()
            .0
            .table_exists(None, "sync_state")
            .unwrap());
    }

    #[test]
    fn reject_newer_schema() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.db");
        Connection::open(&path)
            .unwrap()
            .execute_batch("PRAGMA user_version=3")
            .unwrap();
        assert!(Database::open(&path).is_err());
    }
}
