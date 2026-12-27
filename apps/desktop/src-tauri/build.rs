fn main() {
    println!("cargo:rerun-if-changed=../dist");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "read_workspace",
            "save_workspace",
            "access",
            "automation",
            "ledger",
            "post",
            "estimate",
            "revision",
            "open_browser",
            "backup",
            "entitlement",
            "recovery",
            "sync_workspace",
            "export_pdf",
            "save_export",
        ]),
    ))
    .expect("Could not build desktop resources");
}
