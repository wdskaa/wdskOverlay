//! Idle WebView2 unload manager & cold-start window lifecycle coordinator.
//! Destroys both `overlay` and `gemini-host` WebView2 windows after configured idle timeout
//! so `msedgewebview2.exe` child processes exit and RAM drops to ~15-25 MB, then recreates
//! them seamlessly without label-collision panics on hotkey / tray wakeup.

use crate::gemini_host::{
    create_gemini_host_with_url, publish_status, show_gemini_window, GEMINI_DEFAULT_URL,
    GEMINI_WINDOW_LABEL,
};
use crate::state::{AppState, BridgeStatus};
use crate::winapi_window;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;
use tauri::window::Color;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tokio::sync::{Mutex as AsyncMutex, Notify};

pub const OVERLAY_WINDOW_LABEL: &str = "overlay";
const DESTROY_WAIT_TIMEOUT_MS: u64 = 3_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowPhase {
    Alive,
    Destroying,
    Destroyed,
}

pub struct WindowSlot {
    op_lock: AsyncMutex<()>,
    phase: StdMutex<WindowPhase>,
    destroyed_notify: Arc<Notify>,
}

impl WindowSlot {
    fn new(initial: WindowPhase) -> Self {
        Self {
            op_lock: AsyncMutex::new(()),
            phase: StdMutex::new(initial),
            destroyed_notify: Arc::new(Notify::new()),
        }
    }

    pub fn phase(&self) -> WindowPhase {
        self.phase
            .lock()
            .map(|g| *g)
            .unwrap_or(WindowPhase::Destroyed)
    }

    pub fn set_phase(&self, next: WindowPhase) {
        if let Ok(mut g) = self.phase.lock() {
            *g = next;
        }
    }

    pub fn notify_destroyed(&self) {
        self.set_phase(WindowPhase::Destroyed);
        self.destroyed_notify.notify_waiters();
    }
}

pub struct IdleManager {
    pub overlay: WindowSlot,
    pub gemini: WindowSlot,
    timer_gen: AtomicU64,
    timer_task: StdMutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

impl Default for IdleManager {
    fn default() -> Self {
        Self::new()
    }
}

impl IdleManager {
    pub fn new() -> Self {
        Self {
            overlay: WindowSlot::new(WindowPhase::Destroyed),
            gemini: WindowSlot::new(WindowPhase::Destroyed),
            timer_gen: AtomicU64::new(0),
            timer_task: StdMutex::new(None),
        }
    }

    pub fn mark_overlay_alive(&self) {
        self.overlay.set_phase(WindowPhase::Alive);
    }

    pub fn mark_gemini_alive(&self) {
        self.gemini.set_phase(WindowPhase::Alive);
    }

    pub fn on_overlay_destroyed(&self, app: &AppHandle) {
        if let Some(state) = app.try_state::<AppState>() {
            state.webview_ready.store(false, Ordering::SeqCst);
            state.overlay_visible.store(false, Ordering::SeqCst);
            if let Ok(mut ack) = state.paint_ack.lock() {
                *ack = None;
            }
        }
        self.overlay.notify_destroyed();
    }

    pub fn on_gemini_destroyed(&self, app: &AppHandle) {
        if let Some(state) = app.try_state::<AppState>() {
            state.gemini_window_visible.store(false, Ordering::SeqCst);
        }
        self.gemini.notify_destroyed();
    }

    pub fn cancel(&self) {
        if let Ok(mut guard) = self.timer_task.lock() {
            self.timer_gen.fetch_add(1, Ordering::SeqCst);
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        } else {
            self.timer_gen.fetch_add(1, Ordering::SeqCst);
        }
    }

    pub fn can_enter_idle(&self, app: &AppHandle) -> bool {
        let Some(state) = app.try_state::<AppState>() else {
            return false;
        };

        let idle_secs = state
            .config
            .read()
            .map(|c| c.idle_unload_secs)
            .unwrap_or(0);
        if idle_secs == 0 {
            return false;
        }

        if state.overlay_visible.load(Ordering::SeqCst) {
            return false;
        }
        if state.gemini_window_visible.load(Ordering::SeqCst) {
            return false;
        }
        if state.tray_window.is_active() || state.hud.is_active() {
            return false;
        }

        let is_streaming = state
            .stream
            .read()
            .map(|s| s.is_streaming)
            .unwrap_or(false);
        if is_streaming {
            return false;
        }

        let has_pending_prompt = state
            .pending_prompt
            .lock()
            .map(|p| p.is_some())
            .unwrap_or(false);
        if has_pending_prompt {
            return false;
        }

        let has_pending_nav = state
            .pending_nav
            .lock()
            .map(|p| p.is_some())
            .unwrap_or(false);
        if has_pending_nav {
            return false;
        }

        let has_pending_open = state
            .pending_open
            .lock()
            .map(|p| p.is_some())
            .unwrap_or(false);
        if has_pending_open {
            return false;
        }

        let bridge_busy_or_waking = state
            .bridge_status
            .read()
            .map(|s| s.busy || s.waking)
            .unwrap_or(false);
        if bridge_busy_or_waking {
            return false;
        }

        let any_alive = self.overlay.phase() == WindowPhase::Alive
            || self.gemini.phase() == WindowPhase::Alive
            || app.get_webview_window(OVERLAY_WINDOW_LABEL).is_some()
            || app.get_webview_window(GEMINI_WINDOW_LABEL).is_some();

        any_alive
    }

    pub fn refresh(self: &Arc<Self>, app: AppHandle) {
        let Ok(mut guard) = self.timer_task.lock() else {
            return;
        };
        let expected_gen = self.timer_gen.fetch_add(1, Ordering::SeqCst) + 1;
        if let Some(handle) = guard.take() {
            handle.abort();
        }

        if !self.can_enter_idle(&app) {
            return;
        }

        let idle_secs = app
            .try_state::<AppState>()
            .and_then(|s| s.config.read().ok().map(|c| c.idle_unload_secs))
            .unwrap_or(0);
        if idle_secs == 0 {
            return;
        }

        let mgr = Arc::clone(self);
        let handle = tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(idle_secs)).await;
            mgr.execute_idle_unload(app, expected_gen).await;
        });
        *guard = Some(handle);
    }

    async fn execute_idle_unload(&self, app: AppHandle, expected_gen: u64) {
        if self.timer_gen.load(Ordering::SeqCst) != expected_gen || !self.can_enter_idle(&app) {
            return;
        }

        let destroyed_overlay = self
            .destroy_slot(&self.overlay, &app, OVERLAY_WINDOW_LABEL, expected_gen, true)
            .await;
        let destroyed_gemini = self
            .destroy_slot(&self.gemini, &app, GEMINI_WINDOW_LABEL, expected_gen, false)
            .await;

        if self.timer_gen.load(Ordering::SeqCst) != expected_gen {
            return;
        }

        if destroyed_overlay || destroyed_gemini {
            if let Some(state) = app.try_state::<AppState>() {
                let prev = state
                    .bridge_status
                    .read()
                    .map(|s| s.clone())
                    .unwrap_or_default();
                let sleeping_status = BridgeStatus {
                    gemini_ready: false,
                    needs_login: prev.needs_login,
                    busy: false,
                    sleeping: true,
                    waking: false,
                    active_chat_title: prev.active_chat_title,
                    url: prev.url,
                    active_request_id: None,
                    active_model_name: prev.active_model_name,
                    active_reasoning_level: prev.active_reasoning_level,
                    is_auto_model: prev.is_auto_model,
                };
                publish_status(&app, sleeping_status);
            }
        }
    }

    async fn destroy_slot(
        &self,
        slot: &WindowSlot,
        app: &AppHandle,
        label: &str,
        expected_gen: u64,
        is_overlay: bool,
    ) -> bool {
        let _guard = slot.op_lock.lock().await;

        if self.timer_gen.load(Ordering::SeqCst) != expected_gen || !self.can_enter_idle(app) {
            return false;
        }

        let Some(win) = app.get_webview_window(label) else {
            slot.set_phase(WindowPhase::Destroyed);
            return false;
        };

        let notified = slot.destroyed_notify.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();

        slot.set_phase(WindowPhase::Destroying);

        if is_overlay {
            if let Some(state) = app.try_state::<AppState>() {
                state.webview_ready.store(false, Ordering::SeqCst);
                state.overlay_visible.store(false, Ordering::SeqCst);
                if let Ok(mut pending) = state.pending_open.lock() {
                    *pending = None;
                }
                if let Ok(mut ack) = state.paint_ack.lock() {
                    *ack = None;
                }
            }
        }

        let _ = win.destroy();
        let _ =
            tokio::time::timeout(Duration::from_millis(DESTROY_WAIT_TIMEOUT_MS), notified).await;

        if slot.phase() == WindowPhase::Destroying {
            slot.set_phase(WindowPhase::Destroyed);
        }
        true
    }

    async fn wait_if_destroying(slot: &WindowSlot) {
        if slot.phase() == WindowPhase::Destroying {
            let notified = slot.destroyed_notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if slot.phase() == WindowPhase::Destroying {
                let _ = tokio::time::timeout(
                    Duration::from_millis(DESTROY_WAIT_TIMEOUT_MS),
                    notified,
                )
                .await;
            }
        }
    }

    /// Ensures the `overlay` WebView2 window exists. Returns `Ok(true)` if newly created.
    pub async fn ensure_overlay(&self, app: &AppHandle) -> Result<bool, String> {
        let _guard = self.overlay.op_lock.lock().await;
        Self::wait_if_destroying(&self.overlay).await;

        if let Some(_existing) = app.get_webview_window(OVERLAY_WINDOW_LABEL) {
            self.overlay.set_phase(WindowPhase::Alive);
            return Ok(false);
        }

        let state = app.state::<AppState>();
        state.webview_ready.store(false, Ordering::SeqCst);
        let width = state
            .config
            .read()
            .map(|c| (c.overlay_width + 36) as f64)
            .unwrap_or(756.0);

        let win = WebviewWindowBuilder::new(
            app,
            OVERLAY_WINDOW_LABEL,
            WebviewUrl::App("index.html".into()),
        )
        .title("wdskOverlay")
        .inner_size(width, 148.0)
        .resizable(false)
        .fullscreen(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .shadow(false)
        .center()
        .background_color(Color(0, 0, 0, 0))
        .build()
        .map_err(|e| format!("Failed to recreate overlay window: {e}"))?;

        let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
        winapi_window::configure_overlay_exstyle(&win);

        let app_for_ev = app.clone();
        win.on_window_event(move |event| {
            if matches!(event, WindowEvent::Destroyed) {
                if let Some(st) = app_for_ev.try_state::<AppState>() {
                    st.idle.on_overlay_destroyed(&app_for_ev);
                }
            }
        });

        self.overlay.set_phase(WindowPhase::Alive);
        Ok(true)
    }

    /// Ensures the hidden `gemini-host` WebView2 window exists, recreating it with the
    /// last active Gemini chat URL and persistent profile directory if it was unloaded.
    pub async fn ensure_gemini(&self, app: &AppHandle, show_after: bool) -> Result<bool, String> {
        let _guard = self.gemini.op_lock.lock().await;
        Self::wait_if_destroying(&self.gemini).await;

        let created = if app.get_webview_window(GEMINI_WINDOW_LABEL).is_some() {
            self.gemini.set_phase(WindowPhase::Alive);
            false
        } else {
            let state = app.state::<AppState>();
            let prev = state
                .bridge_status
                .read()
                .map(|s| s.clone())
                .unwrap_or_default();
            let last_url = state.last_chat_url.read().ok().and_then(|g| g.clone());
            let target_url = resolve_wakeup_url(last_url.as_deref());

            let waking_status = BridgeStatus {
                gemini_ready: false,
                needs_login: false,
                busy: false,
                sleeping: false,
                waking: true,
                active_chat_title: prev.active_chat_title,
                url: prev.url.or_else(|| Some(target_url.clone())),
                active_request_id: prev.active_request_id,
                active_model_name: prev.active_model_name,
                active_reasoning_level: prev.active_reasoning_level,
                is_auto_model: prev.is_auto_model,
            };
            publish_status(app, waking_status);

            if let Err(e) = create_gemini_host_with_url(app, &target_url) {
                let mut failed_status = state
                    .bridge_status
                    .read()
                    .map(|s| s.clone())
                    .unwrap_or_default();
                failed_status.waking = false;
                failed_status.sleeping = true;
                publish_status(app, failed_status);
                return Err(format!("Failed to recreate gemini-host: {e}"));
            }
            self.gemini.set_phase(WindowPhase::Alive);
            true
        };

        if show_after {
            if let Some(state) = app.try_state::<AppState>() {
                state.gemini_window_visible.store(true, Ordering::SeqCst);
            }
            show_gemini_window(app);
        }

        Ok(created)
    }
}

pub fn resolve_wakeup_url(last_chat_url: Option<&str>) -> String {
    match last_chat_url {
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.starts_with("https://gemini.google.com/") {
                trimmed.to_string()
            } else {
                GEMINI_DEFAULT_URL.to_string()
            }
        }
        None => GEMINI_DEFAULT_URL.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_valid_gemini_chat_url() {
        assert_eq!(
            resolve_wakeup_url(Some("https://gemini.google.com/app/abc123")),
            "https://gemini.google.com/app/abc123"
        );
    }

    #[test]
    fn falls_back_on_login_or_invalid_url() {
        assert_eq!(
            resolve_wakeup_url(Some("https://accounts.google.com/ServiceLogin")),
            GEMINI_DEFAULT_URL
        );
        assert_eq!(resolve_wakeup_url(Some("")), GEMINI_DEFAULT_URL);
        assert_eq!(resolve_wakeup_url(None), GEMINI_DEFAULT_URL);
    }
}
