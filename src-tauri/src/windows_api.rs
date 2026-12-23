use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemContextSnapshot {
    pub idle_seconds: u64,
    pub is_locked: bool,
    pub foreground_process: Option<String>,
}

/// Applies WS_EX_NOACTIVATE and WS_EX_TOOLWINDOW to the companion window on Windows
/// so it never steals keyboard focus, interrupts typing, or clutters Alt+Tab.
#[cfg(target_os = "windows")]
pub fn apply_no_activate(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let raw_hwnd = hwnd.0;
            let ex_style = GetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE);
            let new_style = ex_style | (WS_EX_NOACTIVATE as isize) | (WS_EX_TOOLWINDOW as isize);
            SetWindowLongPtrW(raw_hwnd, GWL_EXSTYLE, new_style);
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn apply_no_activate(_window: &tauri::WebviewWindow) {}

/// Returns seconds since last user mouse/keyboard input using supported Win32 GetLastInputInfo.
/// Never captures keystrokes or input content.
#[cfg(target_os = "windows")]
pub fn get_idle_seconds() -> u64 {
    use std::mem::size_of;
    use windows_sys::Win32::System::SystemInformation::GetTickCount64;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};

    unsafe {
        let mut lii = LASTINPUTINFO {
            cbSize: size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut lii) == 0 {
            return 0;
        }
        let now_ms = GetTickCount64();
        let now_u32 = (now_ms & 0xFFFF_FFFF) as u32;
        let elapsed_ms = now_u32.wrapping_sub(lii.dwTime) as u64;
        elapsed_ms / 1000
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_idle_seconds() -> u64 {
    0
}

/// Detects whether the Windows desktop session is currently locked using OpenInputDesktop.
#[cfg(target_os = "windows")]
pub fn is_workstation_locked() -> bool {
    use windows_sys::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenInputDesktop, DESKTOP_SWITCHDESKTOP,
    };

    unsafe {
        let desktop = OpenInputDesktop(0, 0, DESKTOP_SWITCHDESKTOP);
        if desktop.is_null() {
            return true;
        }
        CloseDesktop(desktop);
        false
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_workstation_locked() -> bool {
    false
}

/// Read-only lookup of the foreground window's executable basename (e.g., "ms-teams.exe").
/// Never reads window titles, captures screenshots, or injects into any process.
#[cfg(target_os = "windows")]
pub fn get_foreground_process_name() -> Option<String> {
    use std::path::Path;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);

        if ok == 0 || len == 0 {
            return None;
        }
        let full_path = String::from_utf16_lossy(&buf[..len as usize]);
        Path::new(&full_path)
            .file_name()
            .and_then(|s| s.to_str())
            .map(|s| s.to_lowercase())
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_foreground_process_name() -> Option<String> {
    None
}

pub fn query_system_context(include_idle: bool, include_foreground: bool) -> SystemContextSnapshot {
    SystemContextSnapshot {
        idle_seconds: if include_idle { get_idle_seconds() } else { 0 },
        is_locked: if include_idle {
            is_workstation_locked()
        } else {
            false
        },
        foreground_process: if include_foreground {
            get_foreground_process_name()
        } else {
            None
        },
    }
}
