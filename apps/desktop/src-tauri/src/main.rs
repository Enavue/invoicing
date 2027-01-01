fn main() {
    if std::env::args_os().any(|a| a == "--prepare-backup") {
        if let Err(error) = enavue_invoicing::prepare_backup() {
            eprintln!("{error}");
            std::process::exit(1)
        }
        return;
    }
    if std::env::args_os().any(|a| a == "--demo") {
        if let Err(error) = enavue_invoicing::demo::launch() {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    let browser = std::env::args_os().any(|arg| arg == "--browser")
        || std::env::current_exe()
            .ok()
            .and_then(|p| {
                p.file_name()?
                    .to_str()
                    .map(|n| n.starts_with("Enavue Browser"))
            })
            .unwrap_or(false);
    if browser {
        if let Err(error) = enavue_invoicing::browser::run() {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    enavue_invoicing::builder(None)
        .run(tauri::generate_context!())
        .expect("Unable to start Enavue Invoicing");
}
