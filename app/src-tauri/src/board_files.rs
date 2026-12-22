use std::fs::File;
use std::io::{self, Read, Write};
use std::path::Path;
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

const MAX_BYTES: usize = 16 * 1024 * 1024;

fn read_json(path: &Path) -> io::Result<String> {
    let mut bytes = Vec::new();
    File::open(path)?
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > MAX_BYTES {
        return Err(io::Error::other("Board files are limited to 16 MiB."));
    }
    String::from_utf8(bytes).map_err(|_| io::Error::other("Expected a UTF-8 board file."))
}

fn write_json(path: &Path, contents: &str) -> io::Result<()> {
    let directory = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut file = NamedTempFile::new_in(directory)?;
    file.write_all(contents.as_bytes())?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}

// Paths are chosen by the user in the native dialog, never passed by the webview.
#[tauri::command]
pub async fn open_board_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("Vic Jam", &["json"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|err| err.to_string())?;
    read_json(&path)
        .map(Some)
        .map_err(|err| format!("Cannot open board: {err}"))
}

#[tauri::command]
pub async fn save_board_file(
    app: tauri::AppHandle,
    name: String,
    contents: String,
) -> Result<bool, String> {
    if contents.len() > MAX_BYTES || name.contains(['/', '\\']) || !name.ends_with(".json") {
        return Err("Invalid board name or file size.".into());
    }
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("Vic Jam", &["json"])
        .set_file_name(name)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|err| err.to_string())?;
    write_json(&path, &contents).map_err(|err| format!("Cannot save board: {err}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_json_and_reads_unicode() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("board.json");
        write_json(&path, r#"{"title":"Original"}"#).unwrap();
        let text = r#"{"title":"Gateway → Worker"}"#;
        write_json(&path, text).unwrap();
        assert_eq!(read_json(&path).unwrap(), text);
    }

    #[test]
    fn rejects_invalid_and_oversized_files() {
        let file = NamedTempFile::new().unwrap();
        std::fs::write(file.path(), [0xff]).unwrap();
        assert!(read_json(file.path()).is_err());
        file.as_file().set_len(MAX_BYTES as u64 + 1).unwrap();
        assert!(read_json(file.path()).is_err());
    }
}
