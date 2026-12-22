#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[tauri::command]
fn bridge_snapshot() -> bridge_core::Snapshot {
    bridge_core::snapshot()
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![bridge_snapshot])
        .run(tauri::generate_context!())
        .expect("run Vic Jam");
}
