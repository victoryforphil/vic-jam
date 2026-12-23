#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod board_files;
mod sharing;
mod web_link;

#[tauri::command]
fn bridge_snapshot() -> bridge_core::Snapshot {
    bridge_core::snapshot()
}

#[tauri::command]
fn open_source(url: tauri::Url) -> Result<(), String> {
    web_link::check(&url)?;
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(sharing::Session::default())
        .invoke_handler(tauri::generate_handler![
            bridge_snapshot,
            open_source,
            web_link::documents_link,
            web_link::open_documents,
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
