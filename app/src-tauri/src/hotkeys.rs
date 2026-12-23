use crate::gemini_host::GEMINI_WINDOW_LABEL;
use crate::state::{AppState, OverlayOpenPayload};
use crate::winapi_window;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tokio::sync::oneshot;

pub fn register_hotkeys(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let hk_text = state
        .config
        .read()
        .map_err(|_| "Config lock poisoned".to_string())?
        .hotkey_text
        .clone();

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let toggle_shortcut: Shortcut = hk_text
        .parse()
        .map_err(|e| format!("Некорректный хоткей '{hk_text}': {e}"))?;

    let app_toggle = app.clone();
    gs.on_shortcut(toggle_shortcut, move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            let handle = app_toggle.clone();
            tauri::async_runtime::spawn(async move {
                trigger_toggle_overlay(handle).await;
            });
        }
    })
    .map_err(|e| format!("Не удалось зарегистрировать '{hk_text}': {e}"))?;

    Ok(())
}

pub async fn trigger_toggle_overlay(app: AppHandle) {
    let state = app.state::<AppState>();

    if state.overlay_visible.load(Ordering::SeqCst) {
        if let Some(win) = app.get_webview_window("overlay") {
            let _ = app.emit_to("overlay", "overlay:closing", ());
            tokio::time::sleep(Duration::from_millis(160)).await;
            if state.overlay_visible.load(Ordering::SeqCst) {
                winapi_window::hide_and_restore_focus(&win, &state);
                let _ = app.emit_to("overlay", "overlay:hide", ());
                state.idle.refresh(app.clone());
            }
        }
        return;
    }

    open_overlay_mode(app, "overlay").await;
}

pub async fn trigger_settings_overlay(app: AppHandle) {
    open_overlay_mode(app, "settings").await;
}

async fn open_overlay_mode(app: AppHandle, mode: &str) {
    let state = app.state::<AppState>();
    state.idle.cancel();

    // Capture foreground window & target monitor BEFORE recreating any WebView2 windows
    let existing_overlay = app.get_webview_window("overlay");
    let _ = winapi_window::capture_foreground_context(existing_overlay.as_ref(), &state);

    let gemini_needs_wake = app.get_webview_window(GEMINI_WINDOW_LABEL).is_none();
    if gemini_needs_wake {
        let app_g = app.clone();
        let idle_g = Arc::clone(&state.idle);
        tauri::async_runtime::spawn(async move {
            let _ = idle_g.ensure_gemini(&app_g, false).await;
        });
    }

    let mut payload = build_open_payload(&state, mode);
    if gemini_needs_wake && !payload.bridge_status.needs_login {
        payload.bridge_status.sleeping = false;
        payload.bridge_status.waking = true;
        payload.bridge_status.gemini_ready = false;
    }

    if existing_overlay.is_none() || !state.webview_ready.load(Ordering::SeqCst) {
        if let Ok(mut pending) = state.pending_open.lock() {
            *pending = Some(payload);
        }
        if let Err(err) = state.idle.ensure_overlay(&app).await {
            eprintln!("[wdskOverlay] {err}");
            return;
        }
        // In case overlay already became ready while we awaited ensure_overlay
        if state.webview_ready.load(Ordering::SeqCst) {
            if let Some(p) = state.pending_open.lock().ok().and_then(|mut g| g.take()) {
                present_overlay_now(app, p).await;
            }
        }
        return;
    }

    present_overlay_now(app, payload).await;
}

fn build_open_payload(state: &AppState, mode: &str) -> OverlayOpenPayload {
    let bridge_status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    let chats = state.chats.read().map(|c| c.clone()).unwrap_or_default();
    let history = state.history.read().map(|h| h.clone()).unwrap_or_default();
    let models = state.models.read().map(|m| m.clone()).unwrap_or_default();
    let stream = state.stream.read().map(|s| s.clone()).unwrap_or_default();
    let hotkey_text = state
        .config
        .read()
        .map(|c| c.hotkey_text.clone())
        .unwrap_or_else(|_| "Alt+Q".to_string());

    OverlayOpenPayload {
        mode: mode.to_string(),
        bridge_status,
        chats,
        history,
        models,
        stream,
        hotkey_text,
    }
}

pub async fn present_overlay_now(app: AppHandle, payload: OverlayOpenPayload) {
    let Some(win) = app.get_webview_window("overlay") else {
        return;
    };
    let state = app.state::<AppState>();

    let (tx, rx) = oneshot::channel::<()>();
    if let Ok(mut guard) = state.paint_ack.lock() {
        *guard = Some(tx);
    }

    let _ = app.emit_to("overlay", "overlay:open", &payload);

    let _ = tokio::time::timeout(Duration::from_millis(160), rx).await;

    let has_feed = !payload.history.is_empty()
        || payload.stream.is_streaming
        || !payload.stream.markdown.is_empty()
        || payload.stream.error_text.is_some();

    let (width, initial_h) = state
        .config
        .read()
        .map(|c| {
            let h = if payload.mode == "settings" {
                390
            } else if has_feed {
                476
            } else {
                148
            };
            (c.overlay_width + 36, h.min(c.overlay_max_height + 36))
        })
        .unwrap_or((756, 148));

    winapi_window::show_and_focus_overlay(&win, &state, width, initial_h);
}
