mod storage;
mod tray;
mod window_manager;
mod windows_api;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanionWindowOptions {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub logical_size: f64,
    pub always_on_top: bool,
    pub click_through: bool,
    pub visible: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowPosition {
    pub x: i32,
    pub y: i32,
}

pub fn open_panel_window(app: &AppHandle, tab: Option<&str>) {
    if let Some(panel) = app.get_webview_window("panel") {
        window_manager::position_panel_near_companion(app);
        let _ = panel.show();
        let _ = panel.set_focus();
        if let Some(t) = tab {
            let _ = app.emit("panel://select-tab", t);
        }
    }
}

pub fn toggle_panel_window(app: &AppHandle, tab: Option<&str>) {
    if let Some(panel) = app.get_webview_window("panel") {
        if panel.is_visible().unwrap_or(false) && tab.is_none() {
            let _ = panel.hide();
        } else {
            open_panel_window(app, tab);
        }
    }
}

#[tauri::command]
fn load_state(app: AppHandle) -> Result<Option<String>, String> {
    storage::load_state_json(&app)
}

#[tauri::command]
fn save_state(app: AppHandle, json: String) -> Result<(), String> {
    storage::save_state_json(&app, &json)?;
    // Broadcast state update so companion and panel windows stay synchronized
    let _ = app.emit("state://updated", json);
    Ok(())
}

#[tauri::command]
fn apply_companion_window(
    app: AppHandle,
    options: CompanionWindowOptions,
) -> Result<WindowPosition, String> {
    let companion = app
        .get_webview_window("companion")
        .ok_or_else(|| "Companion window not found".to_string())?;

    window_manager::set_companion_logical_size(&app, &companion, options.logical_size);
    let _ = companion.set_always_on_top(options.always_on_top);
    let _ = companion.set_ignore_cursor_events(options.click_through);

    let size = companion
        .outer_size()
        .map_err(|e| format!("Failed reading companion size: {e}"))?;

    let (target_x, target_y) = match (options.x, options.y) {
        (Some(x), Some(y)) => window_manager::clamp_to_visible_monitors(
            &app,
            x,
            y,
            size.width as i32,
            size.height as i32,
        ),
        _ => window_manager::default_companion_position(
            &app,
            size.width as i32,
            size.height as i32,
        ),
    };

    let _ = companion.set_position(PhysicalPosition::new(target_x, target_y));

    if options.visible {
        let _ = companion.show();
        windows_api::apply_no_activate(&companion);
    } else {
        let _ = companion.hide();
    }

    Ok(WindowPosition {
        x: target_x,
        y: target_y,
    })
}

#[tauri::command]
fn get_clamped_companion_position(app: AppHandle) -> Option<WindowPosition> {
    let companion = app.get_webview_window("companion")?;
    let (x, y) = window_manager::ensure_companion_on_screen(&app, &companion)?;
    Some(WindowPosition { x, y })
}

#[tauri::command]
fn toggle_panel(app: AppHandle, tab: Option<String>) {
    toggle_panel_window(&app, tab.as_deref());
}

#[tauri::command]
fn hide_panel(app: AppHandle) {
    if let Some(panel) = app.get_webview_window("panel") {
        let _ = panel.hide();
    }
}

#[tauri::command]
fn sync_tray(
    app: AppHandle,
    visible: bool,
    focus_active: bool,
    meeting_mode: bool,
    always_on_top: bool,
    click_through: bool,
) {
    tray::sync_tray_state(
        &app,
        visible,
        focus_active,
        meeting_mode,
        always_on_top,
        click_through,
    );
}

#[tauri::command]
fn query_system_context(
    include_idle: bool,
    include_foreground: bool,
) -> windows_api::SystemContextSnapshot {
    windows_api::query_system_context(include_idle, include_foreground)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager
            .enable()
            .map_err(|e| format!("Failed to enable launch at startup: {e}"))
    } else {
        manager
            .disable()
            .map_err(|e| format!("Failed to disable launch at startup: {e}"))
    }
}

#[tauri::command]
fn register_hide_shortcut(app: AppHandle, shortcut: String) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if shortcut.trim().is_empty() {
        return Ok(());
    }
    gs.on_shortcut(shortcut.as_str(), move |app_handle, _shortcut, event| {
        if event.state() == ShortcutState::Pressed {
            let _ = app_handle.emit("tray://toggle-visible", ());
        }
    })
    .map_err(|e| format!("Could not register shortcut '{shortcut}': {e}"))
}

#[tauri::command]
fn emit_pet_action(app: AppHandle, action: String) {
    let _ = app.emit("pet://action", action);
}

#[tauri::command]
fn broadcast_reminder(app: AppHandle, payload: Option<serde_json::Value>) {
    let _ = app.emit("reminder://updated", payload);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            // Prevent duplicate instances: gently reveal the companion & panel instead
            if let Some(companion) = app.get_webview_window("companion") {
                let _ = companion.show();
                windows_api::apply_no_activate(&companion);
            }
            open_panel_window(app, None);
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            let handle = app.handle();

            // Setup native Windows system tray
            let tray_handles = tray::setup_tray(handle)?;
            app.manage(tray_handles);

            // Configure companion window: never steal focus, clamped to primary screen,
            // and notify frontend whenever the user moves it so its saved position stays exact.
            if let Some(companion) = app.get_webview_window("companion") {
                windows_api::apply_no_activate(&companion);
                let _ = window_manager::ensure_companion_on_screen(handle, &companion);

                let app_handle = handle.clone();
                companion.on_window_event(move |event| {
                    if let WindowEvent::Moved(pos) = event {
                        let _ = app_handle.emit(
                            "companion://moved",
                            WindowPosition { x: pos.x, y: pos.y },
                        );
                    }
                });
            }

            // Closing the settings/companion panel hides it rather than quitting the app
            if let Some(panel) = app.get_webview_window("panel") {
                let panel_clone = panel.clone();
                panel.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = panel_clone.hide();
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_state,
            save_state,
            apply_companion_window,
            get_clamped_companion_position,
            toggle_panel,
            hide_panel,
            sync_tray,
            query_system_context,
            set_autostart,
            register_hide_shortcut,
            emit_pet_action,
            broadcast_reminder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Pocket Paws");
}
