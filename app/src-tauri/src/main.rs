#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod board_files;
mod sharing;

#[tauri::command]
fn bridge_snapshot() -> bridge_core::Snapshot {
    bridge_core::snapshot()
}

#[tauri::command]
fn open_source(url: tauri::Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Expected a website URL without credentials".into());
    }
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(sharing::Session::default())
        .invoke_handler(tauri::generate_handler![
            bridge_snapshot,
            open_source,
            board_files::open_board_file,
            board_files::save_board_file,
            board_files::save_binary_export,
            sharing::start_sharing,
            sharing::sharing_status,
            sharing::sharing_request,
            sharing::stop_sharing
        ])
        .run(tauri::generate_context!())
        .expect("run Vic Jam");
}
