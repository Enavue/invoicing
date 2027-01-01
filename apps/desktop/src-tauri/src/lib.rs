mod access;
mod accounts;
mod offsite;
pub fn prepare_backup() -> money::Result<()> {
    let root = storage::root()?;
    let info = offsite::run(&root, serde_json::json!({"action":"prepare"}))?;
    println!("{info}");
    Ok(())
}
mod assistant;
#[tauri::command]
async fn access(app: AppHandle, input: Value) -> money::Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if app.state::<DataRoot>().0.is_some() && !cfg!(feature = "desktop-smoke") {
            return Ok(serde_json::json!("demo"));
        }
        app.state::<access::Session>()
            .command(&raw_dir(&app)?, input, None)
    })
    .await
    .map_err(|_| "Sign-in interrupted.")?
}
pub mod browser;
pub mod demo;
#[tauri::command]
async fn automation(app: AppHandle, input: Value) -> money::Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        workspace(&app, "automation", "", |db| assistant::run(db, input))
    })
    .await
    .map_err(|_| "Assistant interrupted.")?
}
mod license;
mod money;
#[tauri::command]
async fn entitlement(app: AppHandle, input: Value) -> money::Result<Value> {
    let owner = allowed(&app, "entitlement", input["action"].as_str().unwrap_or(""))?;
    let mut data = license::command(&data_dir(&app)?, input)?;
    if !owner {
        data["token"] = Value::Null;
    }
    Ok(data)
}
mod pdf;
mod vault;
struct SessionPath(PathBuf);
mod recovery;
mod sales;
mod storage;
mod store;

#[tauri::command]
async fn save_export(app: AppHandle, input: Value) -> money::Result<Value> {
    let root = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || storage::save_export(&root, input))
        .await
        .map_err(|_| "Export interrupted.")?
}
mod sync;
#[tauri::command]
async fn sync_workspace(app: AppHandle, input: Value) -> money::Result<Value> {
    license::guard(&data_dir(&app)?, "sync_workspace", &input)?;
    tauri::async_runtime::spawn_blocking(move || {
        workspace(&app, "sync_workspace", "", |db| sync::run(db, input))
    })
    .await
    .map_err(|_| "Sync interrupted.")?
}
#[tauri::command]
async fn recovery(app: AppHandle, input: Value) -> money::Result<Value> {
    allowed(&app, "recovery", "")?;
    license::guard(&data_dir(&app)?, "recovery", &input)?;
    tauri::async_runtime::spawn_blocking(move || {
        if input["action"] == "offsite" {
            return offsite::manual(&data_dir(&app)?, input["request"].clone());
        }
        let action = input["action"].as_str().unwrap_or("").to_owned();
        workspace(&app, "recovery", &action, |db| recovery::run(db, input))
    })
    .await
    .map_err(|_| "Recovery task interrupted.")?
}
#[tauri::command]
async fn backup(app: AppHandle) -> money::Result<String> {
    tauri::async_runtime::spawn_blocking(move || workspace(&app, "backup", "", |db| db.backup()))
        .await
        .map_err(|_| "Backup interrupted.")?
}
#[cfg(test)]
mod tests;
use pdf::export_pdf;
use serde_json::Value;

#[tauri::command]
async fn ledger(app: AppHandle) -> money::Result<Value> {
    workspace(&app, "ledger", "", |db| db.ledger())
}
#[tauri::command]
async fn post(app: AppHandle, request: Value) -> money::Result<String> {
    license::guard(&data_dir(&app)?, "post", &request)?;
    let action = request["action"].as_str().unwrap_or("").to_owned();
    workspace(&app, "post", &action, |db| db.post(request))
}
#[tauri::command]
fn estimate(pricing: money::Pricing) -> money::Result<money::Totals> {
    money::calculate(&pricing)
}

use std::path::PathBuf;
use store::{Database, Profile, Save};
use tauri::{AppHandle, Manager};

struct DataRoot(Option<PathBuf>);

// Only native code determines the data directory. Retry open after a storage failure.
fn allowed(app: &AppHandle, command: &str, action: &str) -> money::Result<bool> {
    if app.state::<DataRoot>().0.is_some() && !cfg!(feature = "desktop-smoke") {
        return Ok(true);
    }
    app.state::<access::Session>()
        .permit(&raw_dir(app)?, None, command, action)
}
fn workspace<T>(
    app: &AppHandle,
    command: &str,
    action: &str,
    op: impl FnOnce(&mut Database) -> money::Result<T>,
) -> money::Result<T> {
    let dir = data_dir(app)?;
    if app.state::<DataRoot>().0.is_some() && !cfg!(feature = "desktop-smoke") {
        op(&mut open_at(&dir)?)
    } else {
        app.state::<access::Session>()
            .checked(&dir, Some((None, command, action)), op)
    }
}
fn data_dir(app: &AppHandle) -> money::Result<PathBuf> {
    if app.state::<DataRoot>().0.is_none() || cfg!(feature = "desktop-smoke") {
        allowed(app, "read_workspace", "")?;
    }
    raw_dir(app)
}
fn raw_dir(app: &AppHandle) -> money::Result<PathBuf> {
    let dir = match &app.state::<DataRoot>().0 {
        Some(path) => path.clone(),
        None => {
            let pinned = &app.state::<SessionPath>().0;
            storage::check(pinned)?;
            pinned.clone()
        }
    };
    Ok(dir)
}
fn open_at(dir: &std::path::Path) -> money::Result<Database> {
    std::fs::create_dir_all(dir).map_err(|_| "STORAGE")?;
    Database::open(&dir.join("workspace.sqlite3")).map_err(|_| "STORAGE")
}

#[tauri::command]
async fn revision(app: AppHandle) -> money::Result<Value> {
    workspace(&app, "revision", "", |db| db.revision())
}

#[tauri::command]
fn open_browser(app: AppHandle) -> money::Result<()> {
    if let Some(root) = &app.state::<DataRoot>().0 {
        return browser::demo_window(root.clone());
    }
    data_dir(&app)?;
    let exe = std::env::current_exe().map_err(|_| "Cannot find application.")?;
    let mut command = std::process::Command::new(exe);
    command.arg("--browser");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x00000010);
    }
    let mut process = command.spawn().map_err(|_| "Cannot launch browser mode.")?;
    std::thread::spawn(move || {
        let _ = process.wait();
    });
    Ok(())
}

#[tauri::command]
async fn read_workspace(app: AppHandle) -> Result<Option<Profile>, &'static str> {
    workspace(&app, "read_workspace", "", |db| db.read())
}

#[tauri::command]
async fn save_workspace(app: AppHandle, input: Save) -> Result<Profile, &'static str> {
    workspace(&app, "save_workspace", "", |db| db.save(input))
}

pub fn builder(data_root: Option<PathBuf>) -> tauri::Builder<tauri::Wry> {
    tauri::Builder::default()
        .manage(DataRoot(data_root))
        .manage(access::Session::default())
        .setup(|app| {
            if app.state::<DataRoot>().0.is_none() {
                let dir = storage::root().map_err(std::io::Error::other)?;
                app.manage(SessionPath(dir.clone()));
                recovery::start(dir, app.state::<access::Session>().inner().clone());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            access,
            automation,
            entitlement,
            read_workspace,
            save_workspace,
            ledger,
            post,
            estimate,
            revision,
            open_browser,
            backup,
            recovery,
            sync_workspace,
            save_export,
            export_pdf
        ])
}
