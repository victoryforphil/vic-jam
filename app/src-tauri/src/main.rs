#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod board_files;

#[tauri::command]
fn bridge_snapshot() -> bridge_core::Snapshot {
    bridge_core::snapshot()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            bridge_snapshot,
            board_files::open_board_file,
            board_files::save_board_file
        ])
        .run(tauri::generate_context!())
        .expect("run Vic Jam");
}
