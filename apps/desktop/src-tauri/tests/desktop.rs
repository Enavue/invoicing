use std::{env, process::Command, time::Duration};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

// A fresh process per launch gives each WebView its own native event loop.
fn main() {
    let Some(root) = env::var_os("ENAVUE_TEST_ROOT") else {
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(temp.path().join(".enavue-data"), "1").unwrap();
        std::fs::create_dir(temp.path().join("test-drive")).unwrap();
        for phase in ["create", "reopen"] {
            let status = Command::new(env::current_exe().unwrap())
                .env("ENAVUE_TEST_ROOT", temp.path())
                .env("ENAVUE_TEST_PHASE", phase)
                .status()
                .unwrap();
            assert!(status.success(), "desktop smoke failed at {phase}");
            assert!(temp.path().join(phase).is_file());
            let encrypted = std::fs::read(temp.path().join("workspace.sqlite3")).unwrap();
            let target = temp.path().join("test-drive/Enavue Backups");
            let file = std::fs::read_dir(target)
                .unwrap()
                .next()
                .unwrap()
                .unwrap()
                .path();
            if phase == "create" {
                assert_eq!(std::fs::read(file).unwrap(), encrypted);
            }
            assert!(encrypted.starts_with(b"ENVLIVE1"));
            assert!(!encrypted.windows(21).any(|w| w == b"Synthetic Test Studio"));
            let files = std::fs::read_dir(temp.path().join("exports"))
                .unwrap()
                .collect::<Vec<_>>();
            assert_eq!(files.len(), 4);
            for file in files {
                let path = file.unwrap().path();
                let bytes = std::fs::read(&path).unwrap();
                assert!(bytes.starts_with(b"%PDF-") && bytes.len() > 3000);
                if phase == "create" && env::var_os("ENAVUE_KEEP_SAMPLES").is_some() {
                    let dir = std::path::Path::new("target/samples");
                    std::fs::create_dir_all(dir).unwrap();
                    std::fs::copy(&path, dir.join(path.file_name().unwrap())).unwrap();
                }
            }
            println!("WebView {phase} passed");
        }
        return;
    };
    let create = env::var("ENAVUE_TEST_PHASE").unwrap() == "create";
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    context.config_mut().identifier = "com.enavue.invoicing.smoke".into();
    let root = std::path::PathBuf::from(root);
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(240));
        eprintln!("Desktop test timed out");
        std::process::exit(2);
    });
    enavue_invoicing::builder(Some(root.clone()))
        .setup(move |app| {
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .visible(false)
                .data_directory(root.join("webview"))
                .initialization_script(format!(
                    "window.assistantTest={};window.createProfile={create};window.paidCode={};window.cloudAccount={};{}",
                    env::var_os("ENAVUE_ASSISTANT_TEST").is_some(),
                    serde_json::to_string(&env::var("ENAVUE_TEST_LICENSE").ok()).unwrap(),
                    serde_json::to_string(&env::var("ENAVUE_SMOKE_ACCOUNT").ok()).unwrap(),
                    include_str!("desktop.js")
                ))
                .on_document_title_changed(move |window, title| {
                    if title == "smoke-ok" {
                        std::fs::write(root.join(if create { "create" } else { "reopen" }), "ok")
                            .unwrap();
                        window.app_handle().exit(0);
                    }
                    if title.starts_with("smoke-error") {
                        eprintln!("{title}");
                        window.app_handle().exit(1);
                    }
                })
                .build()?;
            Ok(())
        })
        .run(context)
        .unwrap();
}
