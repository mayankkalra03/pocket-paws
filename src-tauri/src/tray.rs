use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};

pub struct TrayMenuHandles {
    pub toggle_visible: MenuItem<tauri::Wry>,
    pub toggle_focus: MenuItem<tauri::Wry>,
    pub meeting_mode: CheckMenuItem<tauri::Wry>,
    pub always_on_top: CheckMenuItem<tauri::Wry>,
    pub click_through: CheckMenuItem<tauri::Wry>,
}

pub fn setup_tray(app: &AppHandle) -> Result<TrayMenuHandles, tauri::Error> {
    let toggle_visible = MenuItem::with_id(app, "toggle_visible", "Hide", true, None::<&str>)?;
    let toggle_focus = MenuItem::with_id(app, "toggle_focus", "Start Focus", true, None::<&str>)?;
    let meeting_mode = CheckMenuItem::with_id(app, "meeting_mode", "Meeting Mode", true, false, None::<&str>)?;
    let always_on_top = CheckMenuItem::with_id(app, "always_on_top", "Always on Top", true, true, None::<&str>)?;
    let click_through = CheckMenuItem::with_id(app, "click_through", "Click-Through", true, false, None::<&str>)?;
    let settings = MenuItem::with_id(app, "open_settings", "Settings", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_visible,
            &toggle_focus,
            &sep1,
            &meeting_mode,
            &always_on_top,
            &click_through,
            &settings,
            &sep2,
            &quit,
        ],
    )?;

    let icon = Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?;

    TrayIconBuilder::with_id("pocket-paws-tray")
        .icon(icon)
        .tooltip("Pocket Paws")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle_visible" => {
                let _ = app.emit("tray://toggle-visible", ());
            }
            "toggle_focus" => {
                let _ = app.emit("tray://toggle-focus", ());
            }
            "meeting_mode" => {
                let _ = app.emit("tray://toggle-meeting-mode", ());
            }
            "always_on_top" => {
                let _ = app.emit("tray://toggle-always-on-top", ());
            }
            "click_through" => {
                let _ = app.emit("tray://toggle-click-through", ());
            }
            "open_settings" => {
                crate::open_panel_window(app, Some("settings"));
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                crate::toggle_panel_window(app, None);
            }
        })
        .build(app)?;

    Ok(TrayMenuHandles {
        toggle_visible,
        toggle_focus,
        meeting_mode,
        always_on_top,
        click_through,
    })
}

pub fn sync_tray_state(
    app: &AppHandle,
    visible: bool,
    focus_active: bool,
    meeting_mode: bool,
    always_on_top: bool,
    click_through: bool,
) {
    if let Some(handles) = app.try_state::<TrayMenuHandles>() {
        let _ = handles
            .toggle_visible
            .set_text(if visible { "Hide" } else { "Show" });
        let _ = handles.toggle_focus.set_text(if focus_active {
            "Stop Focus"
        } else {
            "Start Focus"
        });
        let _ = handles.meeting_mode.set_checked(meeting_mode);
        let _ = handles.always_on_top.set_checked(always_on_top);
        let _ = handles.click_through.set_checked(click_through);
    }
}
