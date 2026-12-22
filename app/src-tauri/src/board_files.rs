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

fn save_filter(name: &str, bytes: usize) -> Result<(&'static str, &'static str), String> {
    if name.contains(['/', '\\']) {
        return Err("Invalid file name.".into());
    }
    match Path::new(name).extension().and_then(|s| s.to_str()) {
        Some("json") if bytes <= MAX_BYTES => Ok(("Vic Jam", "json")),
        // SVG embeds the board's local PNGs as base64, unlike editable JSON.
        Some("svg") if bytes <= 128 * 1024 * 1024 => Ok(("SVG image", "svg")),
        Some("svg") => Err("SVG files are limited to 128 MiB.".into()),
        _ => Err("Invalid board name or file size.".into()),
    }
}

#[tauri::command]
pub async fn save_board_file(
    app: tauri::AppHandle,
    name: String,
    contents: String,
) -> Result<bool, String> {
    let (label, extension) = save_filter(&name, contents.len())?;
    let Some(file) = app
        .dialog()
        .file()
        .add_filter(label, &[extension])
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
    fn svg_filter_accepts_embedded_images_without_relaxing_board_limits() {
        assert_eq!(save_filter("图.svg", MAX_BYTES + 1).unwrap().1, "svg");
        assert_eq!(save_filter("plan.json", MAX_BYTES).unwrap().1, "json");
        assert!(save_filter("plan.json", MAX_BYTES + 1).is_err());
        assert!(save_filter("plan.svg", 128 * 1024 * 1024 + 1).is_err());
        for name in ["../plan.svg", "dir\\plan.svg", "plan.svg.html"] {
            assert!(save_filter(name, 10).is_err());
        }
    }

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
