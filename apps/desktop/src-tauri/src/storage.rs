use crate::money::Result;
use base64::prelude::*;
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

const UNAVAILABLE: &str = "Enavue storage unavailable. Reconnect the configured drive and restart.";
pub fn root() -> Result<PathBuf> {
    resolve(&dirs::data_local_dir().ok_or(UNAVAILABLE)?)
}
pub fn check(path: &Path) -> Result<()> {
    check_resolved(path, root()?)
}
fn check_resolved(path: &Path, resolved: PathBuf) -> Result<()> {
    if resolved != path {
        return Err(UNAVAILABLE);
    }
    Ok(())
}
pub fn managed(dir: &Path) -> bool {
    dir.join(".enavue-data").is_file()
}

fn resolve(local: &Path) -> Result<PathBuf> {
    let config = local.join("com.enavue.invoicing.storage");
    match fs::read_to_string(config) {
        Ok(s) => {
            let path = PathBuf::from(s.trim());
            if path.is_absolute() && managed(&path) {
                Ok(path)
            } else {
                Err(UNAVAILABLE)
            }
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(local.join("com.enavue.invoicing"))
        }
        Err(_) => Err(UNAVAILABLE),
    }
}

// The renderer supplies a suggested name only. Never accept directory paths or overwrite exports.
pub fn save_export(root: &Path, input: Value) -> Result<Value> {
    if !managed(root) {
        return Ok(Value::Null);
    }
    let invalid = "Invalid export.";
    let (stem, ext) = input["name"]
        .as_str()
        .and_then(|n| n.rsplit_once('.'))
        .ok_or(invalid)?;
    if !matches!(ext, "ics" | "json" | "xlsx" | "csv") {
        return Err(invalid);
    }
    let label: String = stem
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .take(60)
        .collect();
    let content = input["content"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 19_900_000)
        .ok_or(invalid)?;
    let bytes = BASE64_STANDARD.decode(content).map_err(|_| invalid)?;
    let dir = root.join(if ext == "json" { "backups" } else { "exports" });
    let path = dir.join(format!("Enavue-{label}-{}.{ext}", uuid::Uuid::new_v4()));
    let error = "Cannot save export. Check the configured drive and available space.";
    let mut file = fs::File::create_new(&path).map_err(|_| error)?;
    if file
        .write_all(&bytes)
        .and_then(|_| file.sync_all())
        .is_err()
    {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(error);
    }
    Ok(json!(path))
}

#[test]
fn shared_private_storage() {
    let local = tempfile::tempdir().unwrap();
    let profile = local.path();
    let default = resolve(profile).unwrap();
    assert_eq!(default, profile.join("com.enavue.invoicing"));
    assert_eq!(save_export(&default, Value::Null).unwrap(), Value::Null);
    let root = profile.join("private data");
    fs::write(
        profile.join("com.enavue.invoicing.storage"),
        root.to_str().unwrap(),
    )
    .unwrap();
    assert!(resolve(profile).is_err());
    fs::create_dir(&root).unwrap();
    assert!(resolve(profile).is_err());
    fs::write(root.join(".enavue-data"), "1").unwrap();
    for dir in ["backups", "exports"] {
        fs::create_dir(root.join(dir)).unwrap();
    }
    assert_eq!(resolve(profile).unwrap(), root);
    assert!(check_resolved(&default, resolve(profile).unwrap()).is_err());
    assert!(check_resolved(&root, resolve(profile).unwrap()).is_ok());
    for ext in ["csv", "ics", "xlsx", "json"] {
        let request = json!({"name":format!("../report.{ext}"),"content":"YWJj"});
        let saved = save_export(&root, request.clone()).unwrap();
        let path = Path::new(saved.as_str().unwrap());
        assert_eq!(
            path.parent().unwrap(),
            root.join(if ext == "json" { "backups" } else { "exports" })
        );
        assert_ne!(saved, save_export(&root, request).unwrap());
        assert_eq!(fs::read(path).unwrap(), b"abc");
    }
    assert!(save_export(&root, json!({"name":"bad.exe","content":"YWJj"})).is_err());
    assert!(!default.exists());
}
