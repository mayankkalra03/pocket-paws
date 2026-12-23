use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const STATE_FILE_NAME: &str = "state.v1.json";
const BACKUP_FILE_NAME: &str = "state.v1.bak.json";
const TEMP_FILE_NAME: &str = "state.v1.tmp.json";

fn state_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create app data dir: {e}"))?;
    Ok(dir)
}

/// Loads the persisted JSON string. If the primary file is missing or corrupted,
/// attempts recovery from the backup file before returning Ok(None) so the frontend
/// cleanly initializes safe defaults.
pub fn load_state_json(app: &AppHandle) -> Result<Option<String>, String> {
    let dir = state_dir(app)?;
    let primary = dir.join(STATE_FILE_NAME);
    let backup = dir.join(BACKUP_FILE_NAME);

    if let Ok(content) = fs::read_to_string(&primary) {
        if serde_json::from_str::<serde_json::Value>(&content).is_ok() {
            return Ok(Some(content));
        }
    }

    if let Ok(content) = fs::read_to_string(&backup) {
        if serde_json::from_str::<serde_json::Value>(&content).is_ok() {
            let _ = fs::copy(&backup, &primary);
            return Ok(Some(content));
        }
    }

    Ok(None)
}

/// Atomically writes validated JSON state and maintains a known-good backup copy.
pub fn save_state_json(app: &AppHandle, json: &str) -> Result<(), String> {
    // Reject invalid JSON before touching disk
    serde_json::from_str::<serde_json::Value>(json)
        .map_err(|e| format!("Refusing to persist invalid JSON: {e}"))?;

    let dir = state_dir(app)?;
    let primary = dir.join(STATE_FILE_NAME);
    let backup = dir.join(BACKUP_FILE_NAME);
    let temp = dir.join(TEMP_FILE_NAME);

    fs::write(&temp, json.as_bytes()).map_err(|e| format!("Failed writing temp state: {e}"))?;

    if primary.exists() {
        let _ = fs::copy(&primary, &backup);
    }

    // On Windows, fs::rename fails if target exists; remove target first safely after backup.
    if primary.exists() {
        let _ = fs::remove_file(&primary);
    }

    fs::rename(&temp, &primary).map_err(|e| format!("Failed promoting temp state: {e}"))?;
    Ok(())
}
