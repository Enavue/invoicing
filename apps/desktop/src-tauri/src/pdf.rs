use crate::money::Result;

#[cfg(windows)]
#[tauri::command]
pub async fn export_pdf(window: tauri::WebviewWindow) -> Result<String> {
    use tauri::Manager;
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, PrintToPdfCompletedHandler};
    use windows::core::{Interface, HSTRING};
    let root = crate::data_dir(window.app_handle())?;
    let dir = if crate::storage::managed(&root) {
        root.join("exports")
    } else if window.state::<crate::DataRoot>().0.is_some() {
        root.join("Enavue")
    } else {
        window
            .path()
            .document_dir()
            .map_err(|_| "Documents folder unavailable.")?
            .join("Enavue")
    };
    std::fs::create_dir_all(&dir).map_err(|_| "Cannot create the export folder.")?;
    let path = dir.join(format!("Enavue-{}.pdf", uuid::Uuid::new_v4()));
    let target = HSTRING::from(path.as_os_str());
    let (send, recv) = std::sync::mpsc::channel();
    window
        .with_webview(move |view| {
            let success = send.clone();
            // All WebView2 COM objects stay on Tauri's UI thread. Only the completion flag crosses threads.
            let run = || -> windows::core::Result<()> {
                unsafe {
                    let web = view.controller().CoreWebView2()?;
                    let env = web.cast::<ICoreWebView2_2>()?.Environment()?;
                    let print = env
                        .cast::<ICoreWebView2Environment6>()?
                        .CreatePrintSettings()?;
                    print.SetPageWidth(210.0 / 25.4)?;
                    print.SetPageHeight(297.0 / 25.4)?;
                    print.SetShouldPrintBackgrounds(true)?;
                    print.SetShouldPrintHeaderAndFooter(false)?;
                    let handler =
                        PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
                            let _ = success.send(result.is_ok() && ok);
                            Ok(())
                        }));
                    web.cast::<ICoreWebView2_7>()?
                        .PrintToPdf(&target, &print, &handler)
                }
            };
            if run().is_err() {
                let _ = send.send(false);
            }
        })
        .map_err(|_| "Printer unavailable.")?;
    let ok = tauri::async_runtime::spawn_blocking(move || {
        recv.recv_timeout(std::time::Duration::from_secs(60))
            .unwrap_or(false)
    })
    .await
    .unwrap_or(false);
    if !ok || !path.is_file() {
        return Err("PDF export failed. Try Print instead.");
    }
    Ok(path.to_string_lossy().into_owned())
}
#[cfg(not(windows))]
#[tauri::command]
pub async fn export_pdf() -> Result<String> {
    Err("Select Save as PDF in the print dialog.")
}
