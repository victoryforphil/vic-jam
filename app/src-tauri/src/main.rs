#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod board_files;
mod sharing;

#[tauri::command]
fn bridge_snapshot() -> bridge_core::Snapshot {
    bridge_core::snapshot()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(sharing::Session::default())
        .invoke_handler(tauri::generate_handler![
            bridge_snapshot,
            board_files::open_board_file,
            board_files::save_board_file,
            board_files::save_png_file,
            sharing::start_sharing,
            sharing::sharing_status,
            sharing::sharing_request,
            sharing::stop_sharing
        ])
        .run(tauri::generate_context!())
        .expect("run Vic Jam");
}
