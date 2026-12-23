use crate::state::AppState;
use std::sync::atomic::Ordering;
use tauri::WebviewWindow;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RectPx {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorWorkArea {
    pub bounds: RectPx,
    pub work_area: RectPx,
    pub scale_factor: f64,
}

impl Default for MonitorWorkArea {
    fn default() -> Self {
        Self {
            bounds: RectPx {
                x: 0,
                y: 0,
                width: 1920,
                height: 1080,
            },
            work_area: RectPx {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
            },
            scale_factor: 1.0,
        }
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::{BOOL, HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO,
        MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    use windows::Win32::System::Threading::AttachThreadInput;
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, BringWindowToTop, GetCursorPos, GetForegroundWindow,
        GetWindowLongPtrW, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, IsWindow,
        IsWindowVisible, SetForegroundWindow, SetWindowLongPtrW, SetWindowLongW, SetWindowPos,
        ShowWindow, GWL_EXSTYLE, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_HIDE,
        WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };

    pub fn get_cursor_pos_px() -> (i32, i32) {
        let mut pt = POINT::default();
        unsafe {
            if GetCursorPos(&mut pt).is_ok() {
                (pt.x, pt.y)
            } else {
                (0, 0)
            }
        }
    }

    pub fn get_monitor_work_area_for_point(px: i32, py: i32) -> MonitorWorkArea {
        unsafe {
            let hmon = MonitorFromPoint(POINT { x: px, y: py }, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmon, &mut info).as_bool() {
                return MonitorWorkArea::default();
            }
            let mut dpi_x = 96u32;
            let mut dpi_y = 96u32;
            let scale_factor =
                if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
                    && dpi_x >= 96
                {
                    (dpi_x as f64) / 96.0
                } else {
                    1.0
                };
            MonitorWorkArea {
                bounds: RectPx {
                    x: info.rcMonitor.left,
                    y: info.rcMonitor.top,
                    width: info.rcMonitor.right - info.rcMonitor.left,
                    height: info.rcMonitor.bottom - info.rcMonitor.top,
                },
                work_area: RectPx {
                    x: info.rcWork.left,
                    y: info.rcWork.top,
                    width: info.rcWork.right - info.rcWork.left,
                    height: info.rcWork.bottom - info.rcWork.top,
                },
                scale_factor,
            }
        }
    }

    pub fn set_window_pos_topmost(hwnd_raw: isize, rect: RectPx, activate: bool) {
        let hwnd = HWND(hwnd_raw as *mut c_void);
        let flags = if activate {
            SET_WINDOW_POS_FLAGS(0)
        } else {
            SWP_NOACTIVATE
        };
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                rect.x,
                rect.y,
                rect.width,
                rect.height,
                flags,
            );
        }
    }

    const CF_UNICODETEXT: u32 = 13;

    pub fn window_hwnd(win: &WebviewWindow) -> Option<HWND> {
        win.hwnd().ok().map(|h| HWND(h.0 as *mut c_void))
    }

    pub fn configure_overlay_exstyle(win: &WebviewWindow) {
        if let Some(hwnd) = window_hwnd(win) {
            unsafe {
                let ex = GetWindowLongW(hwnd, GWL_EXSTYLE);
                let new_ex = (ex | WS_EX_TOOLWINDOW.0 as i32 | WS_EX_TOPMOST.0 as i32)
                    & !(WS_EX_APPWINDOW.0 as i32);
                SetWindowLongW(hwnd, GWL_EXSTYLE, new_ex);
            }
        }
    }

    pub fn capture_foreground_context(win: Option<&WebviewWindow>, state: &AppState) -> isize {
        let overlay_hwnd = win.and_then(window_hwnd);
        let is_visible = state.overlay_visible.load(Ordering::SeqCst);

        unsafe {
            let fg = GetForegroundWindow();
            let target_hwnd = if !is_visible && !fg.0.is_null() && Some(fg) != overlay_hwnd {
                state.prev_hwnd.store(fg.0 as isize, Ordering::SeqCst);
                fg
            } else {
                let saved = state.prev_hwnd.load(Ordering::SeqCst);
                if saved != 0 {
                    HWND(saved as *mut c_void)
                } else {
                    fg
                }
            };

            let hmon = if !target_hwnd.0.is_null() && IsWindow(target_hwnd).as_bool() {
                MonitorFromWindow(target_hwnd, MONITOR_DEFAULTTONEAREST)
            } else {
                let mut pt = POINT::default();
                let _ = GetCursorPos(&mut pt);
                MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST)
            };

            let hmon_raw = hmon.0 as isize;
            state.target_monitor.store(hmon_raw, Ordering::SeqCst);
            hmon_raw
        }
    }

    pub fn monitor_info_and_scale(hmon_raw: isize) -> Option<(MONITORINFO, f64)> {
        unsafe {
            let hmon = if hmon_raw != 0 {
                HMONITOR(hmon_raw as *mut c_void)
            } else {
                let mut pt = POINT::default();
                let _ = GetCursorPos(&mut pt);
                MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST)
            };
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmon, &mut info).as_bool() {
                return None;
            }
            let mut dpi_x: u32 = 96;
            let mut dpi_y: u32 = 96;
            let scale = if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y).is_ok()
                && dpi_x > 0
            {
                dpi_x as f64 / 96.0
            } else {
                1.0
            };
            Some((info, scale))
        }
    }

    pub fn monitor_work_area_for_hud(hmon_raw: isize) -> (RectPx, f64) {
        if let Some((info, scale)) = monitor_info_and_scale(hmon_raw) {
            let wa = info.rcWork;
            (
                RectPx {
                    x: wa.left,
                    y: wa.top,
                    width: wa.right - wa.left,
                    height: wa.bottom - wa.top,
                },
                scale.max(1.0),
            )
        } else {
            (
                RectPx {
                    x: 0,
                    y: 0,
                    width: 1920,
                    height: 1040,
                },
                1.0,
            )
        }
    }

    pub fn hide_window_only(win: &WebviewWindow, state: &AppState) {
        if let Some(hwnd) = window_hwnd(win) {
            unsafe {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
        }
        state.overlay_visible.store(false, Ordering::SeqCst);
    }

    pub fn show_and_focus_overlay(
        win: &WebviewWindow,
        state: &AppState,
        logical_width: u32,
        logical_height: u32,
    ) {
        let Some(overlay_hwnd) = window_hwnd(win) else {
            let _ = win.show();
            let _ = win.set_focus();
            state.overlay_visible.store(true, Ordering::SeqCst);
            return;
        };

        let hmon_raw = state.target_monitor.load(Ordering::SeqCst);
        let (x, y, phys_w, phys_h) = if let Some((info, scale)) = monitor_info_and_scale(hmon_raw) {
            let rc = info.rcWork;
            let pw = ((logical_width as f64) * scale).round() as i32;
            let ph = ((logical_height as f64) * scale).round() as i32;
            let mon_w = rc.right - rc.left;
            let mon_h = rc.bottom - rc.top;
            let px = rc.left + (mon_w - pw) / 2;
            let py = rc.top + (mon_h - ph) / 2;
            (
                px.clamp(rc.left + 8, (rc.right - pw - 8).max(rc.left + 8)),
                py.clamp(rc.top + 8, (rc.bottom - ph - 8).max(rc.top + 8)),
                pw,
                ph,
            )
        } else {
            (200, 120, logical_width as i32, logical_height as i32)
        };

        unsafe {
            let fg_hwnd = GetForegroundWindow();
            let overlay_tid = GetWindowThreadProcessId(overlay_hwnd, None);
            let fg_tid = if !fg_hwnd.0.is_null() {
                GetWindowThreadProcessId(fg_hwnd, None)
            } else {
                0
            };

            let attached = if fg_tid != 0 && overlay_tid != 0 && fg_tid != overlay_tid {
                AttachThreadInput(overlay_tid, fg_tid, BOOL(1)).as_bool()
            } else {
                false
            };

            let _ = SetWindowPos(
                overlay_hwnd,
                HWND_TOPMOST,
                x,
                y,
                phys_w,
                phys_h,
                SWP_SHOWWINDOW,
            );
            let _ = BringWindowToTop(overlay_hwnd);
            let _ = SetForegroundWindow(overlay_hwnd);

            if attached {
                let _ = AttachThreadInput(overlay_tid, fg_tid, BOOL(0));
            }
        }

        let _ = win.set_focus();
        state.overlay_visible.store(true, Ordering::SeqCst);
    }

    pub fn resize_overlay_height(win: &WebviewWindow, state: &AppState, logical_height: u32) {
        let Some(overlay_hwnd) = window_hwnd(win) else {
            return;
        };
        let hmon_raw = state.target_monitor.load(Ordering::SeqCst);
        let (rc_work, scale) = if let Some((info, s)) = monitor_info_and_scale(hmon_raw) {
            (Some(info.rcWork), s)
        } else {
            (None, 1.0)
        };
        let max_h = state
            .config
            .read()
            .map(|c| c.overlay_max_height + 36)
            .unwrap_or(636);
        let clamped_logical = logical_height.clamp(128, max_h);
        let phys_h = ((clamped_logical as f64) * scale).round() as i32;

        unsafe {
            let mut rc = RECT::default();
            if GetWindowRect(overlay_hwnd, &mut rc).is_ok() {
                let phys_w = rc.right - rc.left;
                if let Some(wa) = rc_work {
                    let mon_w = wa.right - wa.left;
                    let mon_h = wa.bottom - wa.top;
                    let px = (wa.left + (mon_w - phys_w) / 2)
                        .clamp(wa.left + 8, (wa.right - phys_w - 8).max(wa.left + 8));
                    let py = (wa.top + (mon_h - phys_h) / 2)
                        .clamp(wa.top + 8, (wa.bottom - phys_h - 8).max(wa.top + 8));
                    let _ = SetWindowPos(
                        overlay_hwnd,
                        HWND_TOPMOST,
                        px,
                        py,
                        phys_w,
                        phys_h,
                        SWP_NOZORDER | SWP_NOACTIVATE,
                    );
                } else {
                    let _ = SetWindowPos(
                        overlay_hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        phys_w,
                        phys_h,
                        SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE,
                    );
                }
            }
        }
    }

    pub fn hide_and_restore_focus(win: &WebviewWindow, state: &AppState) {
        let overlay_hwnd = window_hwnd(win);
        let prev_raw = state.prev_hwnd.swap(0, Ordering::SeqCst);

        unsafe {
            if let Some(hwnd) = overlay_hwnd {
                let _ = ShowWindow(hwnd, SW_HIDE);
            }
            state.overlay_visible.store(false, Ordering::SeqCst);

            if prev_raw != 0 {
                let prev = HWND(prev_raw as *mut c_void);
                if IsWindow(prev).as_bool() && IsWindowVisible(prev).as_bool() {
                    let mut pid: u32 = 0;
                    let _ = GetWindowThreadProcessId(prev, Some(&mut pid));
                    if pid != 0 {
                        let _ = AllowSetForegroundWindow(pid);
                    }
                    let _ = SetForegroundWindow(prev);
                }
            }
        }
    }

    /// Click-through, non-activating, topmost extended styles for `#hud` toast.
    pub fn apply_hud_ex_styles(hwnd_raw: isize) {
        let hwnd = HWND(hwnd_raw as *mut c_void);
        unsafe {
            let cur = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let desired = (cur & !(WS_EX_APPWINDOW.0 as isize))
                | (WS_EX_NOACTIVATE.0 as isize)
                | (WS_EX_TRANSPARENT.0 as isize)
                | (WS_EX_TOOLWINDOW.0 as isize)
                | (WS_EX_TOPMOST.0 as isize);
            let _ = SetWindowLongPtrW(hwnd, GWL_EXSTYLE, desired);
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
            );
        }
    }

    pub fn show_hud_no_activate(hwnd_raw: isize, rect: RectPx) {
        let hwnd = HWND(hwnd_raw as *mut c_void);
        unsafe {
            let _ = SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                rect.x,
                rect.y,
                rect.width,
                rect.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW,
            );
        }
    }

    pub fn hide_window_native(hwnd_raw: isize) {
        let hwnd = HWND(hwnd_raw as *mut c_void);
        unsafe {
            let _ = ShowWindow(hwnd, SW_HIDE);
        }
    }

    pub fn set_clipboard_text(text: &str) -> Result<(), String> {
        let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes = wide.len() * size_of::<u16>();

        unsafe {
            OpenClipboard(HWND::default()).map_err(|e| format!("OpenClipboard failed: {e}"))?;
            let _ = EmptyClipboard();

            let hmem = match GlobalAlloc(GMEM_MOVEABLE, bytes) {
                Ok(h) => h,
                Err(e) => {
                    let _ = CloseClipboard();
                    return Err(format!("GlobalAlloc failed: {e}"));
                }
            };

            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                let _ = CloseClipboard();
                return Err("GlobalLock returned null".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr as *mut u16, wide.len());
            let _ = GlobalUnlock(hmem);

            let res = SetClipboardData(
                CF_UNICODETEXT,
                windows::Win32::Foundation::HANDLE(hmem.0),
            );
            let _ = CloseClipboard();
            res.map_err(|e| format!("SetClipboardData failed: {e}"))?;
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod win {
    use super::*;

    pub fn configure_overlay_exstyle(_win: &WebviewWindow) {}
    pub fn get_cursor_pos_px() -> (i32, i32) {
        (0, 0)
    }
    pub fn get_monitor_work_area_for_point(_px: i32, _py: i32) -> MonitorWorkArea {
        MonitorWorkArea::default()
    }
    pub fn set_window_pos_topmost(_hwnd_raw: isize, _rect: RectPx, _activate: bool) {}
    pub fn capture_foreground_context(_win: Option<&WebviewWindow>, _state: &AppState) -> isize {
        0
    }
    pub fn monitor_work_area_for_hud(_hmon_raw: isize) -> (RectPx, f64) {
        (
            RectPx {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
            },
            1.0,
        )
    }
    pub fn hide_window_only(win: &WebviewWindow, state: &AppState) {
        let _ = win.hide();
        state.overlay_visible.store(false, Ordering::SeqCst);
    }
    pub fn show_and_focus_overlay(
        win: &WebviewWindow,
        state: &AppState,
        _logical_width: u32,
        _logical_height: u32,
    ) {
        let _ = win.show();
        let _ = win.set_focus();
        state.overlay_visible.store(true, Ordering::SeqCst);
    }
    pub fn resize_overlay_height(_win: &WebviewWindow, _state: &AppState, _logical_height: u32) {}
    pub fn hide_and_restore_focus(win: &WebviewWindow, state: &AppState) {
        let _ = win.hide();
        state.overlay_visible.store(false, Ordering::SeqCst);
    }
    pub fn apply_hud_ex_styles(_hwnd_raw: isize) {}
    pub fn show_hud_no_activate(_hwnd_raw: isize, _rect: RectPx) {}
    pub fn hide_window_native(_hwnd_raw: isize) {}
    pub fn set_clipboard_text(_text: &str) -> Result<(), String> {
        Err("Clipboard helper is Windows-only".to_string())
    }
}

pub use win::*;
