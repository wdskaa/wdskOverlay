//! Lazy `#hud` click-through toast window manager with native Win32 non-activating styles:
//! `WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_TOPMOST`.
//! Never calls `win.show()` or `win.set_focus()`, so fullscreen/borderless games never lose focus.

use crate::state::AppState;
use crate::winapi_window::{
    apply_hud_ex_styles, hide_window_native, monitor_work_area_for_hud, show_hud_no_activate,
    RectPx,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tokio::sync::{Mutex as AsyncMutex, Notify};

pub const HUD_WIDTH_LOGICAL: i32 = 388;
pub const HUD_HEIGHT_LOGICAL: i32 = 108;
pub const HUD_EDGE_OFFSET_LOGICAL: i32 = 8;
pub const HUD_EXIT_ANIM_MS: u64 = 320;
pub const HUD_IDLE_REAP_MS: u64 = 20_000;
const DESTROY_WAIT_TIMEOUT_MS: u64 = 3_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HudToastPayload {
    pub id: i64,
    pub kind: String, // "done" | "error"
    pub title: String,
    pub preview: String,
    pub hotkey: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HudPhase {
    Destroyed,
    Hidden,
    Visible,
    Destroying,
}

#[derive(Debug)]
struct HudInner {
    phase: HudPhase,
    seq_id: i64,
    generation: u64,
    pending_payload: Option<HudToastPayload>,
}

pub struct HudManager {
    op_lock: AsyncMutex<()>,
    hud_ready: AtomicBool,
    inner: StdMutex<HudInner>,
    destroyed_notify: Arc<Notify>,
}

impl Default for HudManager {
    fn default() -> Self {
        Self::new()
    }
}

impl HudManager {
    pub fn new() -> Self {
        Self {
            op_lock: AsyncMutex::new(()),
            hud_ready: AtomicBool::new(false),
            inner: StdMutex::new(HudInner {
                phase: HudPhase::Destroyed,
                seq_id: 0,
                generation: 0,
                pending_payload: None,
            }),
            destroyed_notify: Arc::new(Notify::new()),
        }
    }

    pub fn is_active(&self) -> bool {
        self.inner
            .lock()
            .map(|g| g.phase == HudPhase::Visible)
            .unwrap_or(false)
    }

    pub fn on_window_destroyed(&self, app: &AppHandle) {
        self.hud_ready.store(false, Ordering::SeqCst);
        if let Ok(mut g) = self.inner.lock() {
            g.phase = HudPhase::Destroyed;
        }
        self.destroyed_notify.notify_waiters();
        if let Some(state) = app.try_state::<AppState>() {
            state.idle.refresh(app.clone());
        }
    }

    pub async fn show(
        self: &Arc<Self>,
        app: AppHandle,
        mut payload: HudToastPayload,
        target_monitor: isize,
    ) {
        if let Some(state) = app.try_state::<AppState>() {
            state.idle.cancel();
        }
        let _guard = self.op_lock.lock().await;

        let need_wait_destroyed = self
            .inner
            .lock()
            .map(|g| g.phase == HudPhase::Destroying)
            .unwrap_or(false);
        if need_wait_destroyed {
            let notified = self.destroyed_notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let still_destroying = self
                .inner
                .lock()
                .map(|g| g.phase == HudPhase::Destroying)
                .unwrap_or(false);
            if still_destroying {
                let _ =
                    tokio::time::timeout(Duration::from_millis(DESTROY_WAIT_TIMEOUT_MS), notified)
                        .await;
            }
        }

        let (id, gen_id, already_ready) = {
            let Ok(mut g) = self.inner.lock() else {
                return;
            };
            g.seq_id += 1;
            g.generation = g.generation.wrapping_add(1);
            payload.id = g.seq_id;
            let ready =
                self.hud_ready.load(Ordering::SeqCst) && app.get_webview_window("hud").is_some();
            if !ready {
                g.pending_payload = Some(payload.clone());
            } else {
                g.pending_payload = None;
            }
            (payload.id, g.generation, ready)
        };

        let win = match app.get_webview_window("hud") {
            Some(existing) => existing,
            None => {
                match WebviewWindowBuilder::new(&app, "hud", WebviewUrl::App("index.html#hud".into()))
                    .title("wdskOverlay HUD")
                    .inner_size(HUD_WIDTH_LOGICAL as f64, HUD_HEIGHT_LOGICAL as f64)
                    .transparent(true)
                    .decorations(false)
                    .shadow(false)
                    .resizable(false)
                    .skip_taskbar(true)
                    .focused(false)
                    .visible(false)
                    .always_on_top(true)
                    .background_color(Color(0, 0, 0, 0))
                    .build()
                {
                    Ok(w) => {
                        let _ = w.set_ignore_cursor_events(true);
                        if let Ok(hwnd) = w.hwnd() {
                            apply_hud_ex_styles(hwnd.0 as isize);
                        }
                        let mgr_weak = Arc::downgrade(self);
                        let app_ev = app.clone();
                        w.on_window_event(move |ev| {
                            if matches!(ev, WindowEvent::Destroyed) {
                                if let Some(m) = mgr_weak.upgrade() {
                                    m.on_window_destroyed(&app_ev);
                                }
                            }
                        });
                        w
                    }
                    Err(_) => return,
                }
            }
        };

        if already_ready {
            self.deliver_and_schedule_hide(&app, &win, payload, id, gen_id, target_monitor);
        }
    }

    pub fn mark_ready(
        self: &Arc<Self>,
        app: AppHandle,
        target_monitor: isize,
    ) -> Option<HudToastPayload> {
        let pending = {
            let Ok(mut g) = self.inner.lock() else {
                return None;
            };
            self.hud_ready.store(true, Ordering::SeqCst);
            g.pending_payload.take().map(|p| (p, g.generation))
        };

        if let (Some((payload, gen_id)), Some(win)) = (pending, app.get_webview_window("hud")) {
            let id = payload.id;
            self.deliver_and_schedule_hide(
                &app,
                &win,
                payload.clone(),
                id,
                gen_id,
                target_monitor,
            );
            return Some(payload);
        }
        None
    }

    fn deliver_and_schedule_hide(
        self: &Arc<Self>,
        app: &AppHandle,
        win: &tauri::WebviewWindow,
        payload: HudToastPayload,
        id: i64,
        gen_id: u64,
        target_monitor: isize,
    ) {
        let (wa, scale) = monitor_work_area_for_hud(target_monitor);
        let w_px = ((HUD_WIDTH_LOGICAL as f64) * scale).round() as i32;
        let h_px = ((HUD_HEIGHT_LOGICAL as f64) * scale).round() as i32;
        let offset_px = ((HUD_EDGE_OFFSET_LOGICAL as f64) * scale).round() as i32;

        // Top-right corner of the active monitor with clean margin
        let rect = RectPx {
            x: wa.x + wa.width - w_px - offset_px,
            y: wa.y + offset_px,
            width: w_px,
            height: h_px,
        };

        let duration_ms = payload.duration_ms.clamp(2000, 10000);

        let _ = win.set_ignore_cursor_events(true);
        if let Ok(hwnd) = win.hwnd() {
            apply_hud_ex_styles(hwnd.0 as isize);
            show_hud_no_activate(hwnd.0 as isize, rect);
        }

        if let Ok(mut g) = self.inner.lock() {
            g.phase = HudPhase::Visible;
        }
        let _ = app.emit_to("hud", "hud:show", &payload);

        let mgr = Arc::clone(self);
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(duration_ms)).await;
            let still_current = mgr
                .inner
                .lock()
                .map(|g| g.generation == gen_id)
                .unwrap_or(false);
            if !still_current {
                return;
            }
            let _ = app_clone.emit_to("hud", "hud:hide", json!({ "id": id }));
            tokio::time::sleep(Duration::from_millis(HUD_EXIT_ANIM_MS)).await;
            mgr.hide_and_schedule_reap(&app_clone, gen_id).await;
        });
    }

    async fn hide_and_schedule_reap(self: &Arc<Self>, app: &AppHandle, expected_gen: u64) {
        {
            let _guard = self.op_lock.lock().await;
            let still_current = self
                .inner
                .lock()
                .map(|g| g.generation == expected_gen)
                .unwrap_or(false);
            if !still_current {
                return;
            }
            if let Some(win) = app.get_webview_window("hud") {
                if let Ok(hwnd) = win.hwnd() {
                    hide_window_native(hwnd.0 as isize);
                } else {
                    let _ = win.hide();
                }
            }
            if let Ok(mut g) = self.inner.lock() {
                g.phase = HudPhase::Hidden;
            }
            if let Some(state) = app.try_state::<AppState>() {
                state.idle.refresh(app.clone());
            }
        }

        tokio::time::sleep(Duration::from_millis(HUD_IDLE_REAP_MS)).await;
        self.reap_if_idle(app, expected_gen).await;
    }

    async fn reap_if_idle(&self, app: &AppHandle, expected_gen: u64) {
        let _guard = self.op_lock.lock().await;
        {
            let Ok(mut g) = self.inner.lock() else {
                return;
            };
            if g.generation != expected_gen
                || g.phase != HudPhase::Hidden
                || g.pending_payload.is_some()
            {
                return;
            }
            g.phase = HudPhase::Destroying;
            self.hud_ready.store(false, Ordering::SeqCst);
        }

        let notified = self.destroyed_notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        if let Some(win) = app.get_webview_window("hud") {
            let _ = win.destroy();
            let _ = tokio::time::timeout(Duration::from_millis(DESTROY_WAIT_TIMEOUT_MS), notified)
                .await;
            if let Ok(mut g) = self.inner.lock() {
                if g.phase == HudPhase::Destroying {
                    g.phase = HudPhase::Destroyed;
                }
            }
        } else if let Ok(mut g) = self.inner.lock() {
            g.phase = HudPhase::Destroyed;
        }
    }
}

pub fn extract_preview_line(markdown: &str) -> String {
    for raw_line in markdown.lines() {
        let cleaned = raw_line
            .trim()
            .trim_start_matches(|c: char| matches!(c, '#' | '>' | '-' | '*' | '`' | ' '))
            .replace("**", "")
            .replace("__", "")
            .replace('`', "");
        let trimmed = cleaned.trim();
        if !trimmed.is_empty() {
            let mut out: String = trimmed.chars().take(72).collect();
            if trimmed.chars().count() > 72 {
                out.push('…');
            }
            return out;
        }
    }
    "Ответ готов".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_clean_first_line_preview() {
        let md = "\n### **Привет, мир!**\nВторая строка";
        assert_eq!(extract_preview_line(md), "Привет, мир!");
    }
}
