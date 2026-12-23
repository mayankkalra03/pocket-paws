use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

const TASKBAR_MARGIN_LOGICAL: f64 = 0.0;
const EDGE_MARGIN_LOGICAL: f64 = 0.0;

/// Clamps the given (x, y) physical position so the window stays completely inside
/// an available monitor's visible area. Restores off-screen windows after monitor disconnect.
pub fn clamp_to_visible_monitors(
    app: &AppHandle,
    x: i32,
    y: i32,
    width_px: i32,
    height_px: i32,
) -> (i32, i32) {
    let monitors = app.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        return (x.max(0), y.max(0));
    }

    let center_x = x + width_px / 2;
    let center_y = y + height_px / 2;

    // Find monitor containing the window center, otherwise pick primary (or first) monitor
    let target = monitors
        .iter()
        .find(|m| {
            let pos = m.position();
            let size = m.size();
            center_x >= pos.x
                && center_x <= pos.x + size.width as i32
                && center_y >= pos.y
                && center_y <= pos.y + size.height as i32
        })
        .or_else(|| app.primary_monitor().ok().flatten().as_ref().and_then(|pm| {
            monitors.iter().find(|m| m.position() == pm.position() && m.size() == pm.size())
        }))
        .unwrap_or(&monitors[0]);

    let m_pos = target.position();
    let m_size = target.size();
    let scale = target.scale_factor();
    let taskbar_px = (TASKBAR_MARGIN_LOGICAL * scale) as i32;
    let margin_px = (EDGE_MARGIN_LOGICAL * scale) as i32;

    let min_x = m_pos.x + margin_px;
    let max_x = (m_pos.x + m_size.width as i32 - width_px - margin_px).max(min_x);
    let min_y = m_pos.y + margin_px;
    let max_y = (m_pos.y + m_size.height as i32 - height_px - taskbar_px).max(min_y);

    (x.clamp(min_x, max_x), y.clamp(min_y, max_y))
}

/// Places the companion in the bottom-right corner of the primary monitor on first launch.
pub fn default_companion_position(app: &AppHandle, width_px: i32, height_px: i32) -> (i32, i32) {
    if let Ok(Some(primary)) = app.primary_monitor() {
        let pos = primary.position();
        let size = primary.size();
        let scale = primary.scale_factor();
        let x = pos.x + size.width as i32 - width_px - (36.0 * scale) as i32;
        let y = pos.y + size.height as i32 - height_px - (64.0 * scale) as i32;
        return clamp_to_visible_monitors(app, x, y, width_px, height_px);
    }
    (120, 120)
}

/// Ensures the companion window is inside visible bounds right now and returns its clamped position.
pub fn ensure_companion_on_screen(app: &AppHandle, window: &WebviewWindow) -> Option<(i32, i32)> {
    let pos = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    let (cx, cy) = clamp_to_visible_monitors(
        app,
        pos.x,
        pos.y,
        size.width as i32,
        size.height as i32,
    );
    if cx != pos.x || cy != pos.y {
        let _ = window.set_position(PhysicalPosition::new(cx, cy));
    }
    Some((cx, cy))
}

/// Positions the compact Companion Panel adjacent to the golden retriever without going off-screen.
pub fn position_panel_near_companion(app: &AppHandle) {
    let Some(companion) = app.get_webview_window("companion") else {
        return;
    };
    let Some(panel) = app.get_webview_window("panel") else {
        return;
    };

    let Ok(c_pos) = companion.outer_position() else {
        return;
    };
    let Ok(c_size) = companion.outer_size() else {
        return;
    };
    let Ok(p_size) = panel.outer_size() else {
        return;
    };
    let scale = companion.scale_factor().unwrap_or(1.0);
    let gap = (12.0 * scale) as i32;

    // Prefer opening to the left of the pet; clamp_to_visible_monitors handles screen edges cleanly.
    let desired_x = c_pos.x - p_size.width as i32 - gap;
    let desired_y = c_pos.y + c_size.height as i32 - p_size.height as i32;

    let (clamped_x, clamped_y) = clamp_to_visible_monitors(
        app,
        desired_x,
        desired_y,
        p_size.width as i32,
        p_size.height as i32,
    );

    let _ = panel.set_position(PhysicalPosition::new(clamped_x, clamped_y));
}

pub fn set_companion_logical_size(app: &AppHandle, window: &WebviewWindow, logical_px: f64) {
    let scale = window.scale_factor().unwrap_or(1.0);
    let phys = (logical_px * scale).round() as u32;
    let _ = window.set_size(PhysicalSize::new(phys, phys));
    let _ = ensure_companion_on_screen(app, window);
}
