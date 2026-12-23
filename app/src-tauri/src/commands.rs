use crate::attachments::{read_files_from_paths, FileAttachment};
use crate::autostart::{is_autostart_enabled, set_autostart_enabled};
use crate::config::{save_config, AppConfig};
use crate::gemini_host::{
    dispatch_send_prompt, dispatch_to_gemini, fail_pending_prompt, handle_bridge_event,
    reload_gemini_host as reload_host, GEMINI_DEFAULT_URL, GEMINI_WINDOW_LABEL,
};
use crate::hotkeys::{
    present_overlay_now, register_hotkeys, trigger_settings_overlay, trigger_toggle_overlay,
};
use crate::hud_window::HudToastPayload;
use crate::protocol::{BridgeEvent, ChatItem, ChatMessage, HostCommand, ModelsState};
use crate::state::{ActiveStreamState, AppState, BridgeStatus, PendingNav, PendingPrompt};
use crate::winapi_window;
use serde::Serialize;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

const WAKE_PROMPT_TIMEOUT_SECS: u64 = 30;

#[derive(Debug, Clone, Serialize)]
pub struct BridgeSnapshot {
    pub status: BridgeStatus,
    pub chats: Vec<ChatItem>,
    pub history: Vec<ChatMessage>,
    pub models: ModelsState,
    pub stream: ActiveStreamState,
    pub hotkey_text: String,
}

#[tauri::command]
pub async fn bridge_event(app: AppHandle, payload: BridgeEvent) {
    handle_bridge_event(&app, payload);
}

#[tauri::command]
pub async fn hud_ready(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<HudToastPayload>, String> {
    let target_monitor = state.target_monitor.load(Ordering::SeqCst);
    Ok(state.hud.mark_ready(app, target_monitor))
}

#[tauri::command]
pub async fn tray_resize(
    app: AppHandle,
    state: State<'_, AppState>,
    height: f64,
) -> Result<(), String> {
    state.tray_window.resize(&app, height);
    Ok(())
}

#[tauri::command]
pub async fn tray_hide(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mgr = Arc::clone(&state.tray_window);
    mgr.hide(&app).await;
    Ok(())
}

#[tauri::command]
pub async fn tray_open_overlay(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mgr = Arc::clone(&state.tray_window);
    mgr.hide(&app).await;
    trigger_toggle_overlay(app).await;
    Ok(())
}

#[tauri::command]
pub async fn tray_open_settings(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mgr = Arc::clone(&state.tray_window);
    mgr.hide(&app).await;
    trigger_settings_overlay(app).await;
    Ok(())
}

#[tauri::command]
pub async fn reload_gemini_host(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.idle.cancel();
    if app.get_webview_window(GEMINI_WINDOW_LABEL).is_none() {
        state.idle.ensure_gemini(&app, false).await?;
        return Ok(());
    }
    reload_host(&app)
}

#[tauri::command]
pub fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.exiting.store(true, Ordering::SeqCst);
    state.idle.cancel();
    app.exit(0);
}

#[tauri::command]
pub async fn overlay_ready(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.webview_ready.store(true, Ordering::SeqCst);
    let pending = state.pending_open.lock().ok().and_then(|mut g| g.take());
    if let Some(payload) = pending {
        tauri::async_runtime::spawn(async move {
            present_overlay_now(app, payload).await;
        });
    }
    Ok(())
}

#[tauri::command]
pub fn overlay_painted(state: State<'_, AppState>) {
    if let Ok(mut guard) = state.paint_ack.lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.send(());
        }
    }
}

#[tauri::command]
pub async fn hide_overlay(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("overlay") {
        winapi_window::hide_and_restore_focus(&win, &state);
    }
    state.idle.refresh(app);
    Ok(())
}

#[tauri::command]
pub async fn open_gemini_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let mgr = Arc::clone(&state.tray_window);
    mgr.hide(&app).await;
    state.idle.cancel();
    if let Some(win) = app.get_webview_window("overlay") {
        winapi_window::hide_window_only(&win, &state);
    }
    state.idle.ensure_gemini(&app, true).await?;
    Ok(())
}

#[tauri::command]
pub async fn resize_overlay_height(
    app: AppHandle,
    state: State<'_, AppState>,
    height: u32,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("overlay") {
        winapi_window::resize_overlay_height(&win, &state, height);
    }
    Ok(())
}

#[tauri::command]
pub fn get_bridge_state(state: State<'_, AppState>) -> BridgeSnapshot {
    let status = state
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
    BridgeSnapshot {
        status,
        chats,
        history,
        models,
        stream,
        hotkey_text,
    }
}

#[tauri::command]
pub async fn refresh_chats(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if status.needs_login {
        return Ok(());
    }
    if app.get_webview_window(GEMINI_WINDOW_LABEL).is_none() || !status.gemini_ready {
        state.idle.cancel();
        state.idle.ensure_gemini(&app, false).await?;
        return Ok(());
    }
    dispatch_to_gemini(&app, &HostCommand::GetChats)?;
    let _ = dispatch_to_gemini(&app, &HostCommand::GetHistory);
    Ok(())
}

#[tauri::command]
pub async fn select_chat(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    id: Option<String>,
) -> Result<(), String> {
    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if status.needs_login {
        return Ok(());
    }
    if let Ok(mut p) = state.pending_prompt.lock() {
        *p = None;
    }
    let cached_history = state
        .history_cache
        .read()
        .ok()
        .and_then(|c| c.get(&url).cloned());
    if let Ok(mut h) = state.history.write() {
        *h = cached_history.clone().unwrap_or_default();
    }
    if let Ok(mut s) = state.stream.write() {
        *s = ActiveStreamState::default();
    }
    if url.starts_with("https://gemini.google.com/") {
        if let Ok(mut last) = state.last_chat_url.write() {
            *last = Some(url.clone());
        }
    }
    if let Some(cached) = cached_history {
        let _ = app.emit_to("overlay", "gemini:history", &cached);
    }

    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if !status.gemini_ready && !status.needs_login {
        if let Ok(mut nav) = state.pending_nav.lock() {
            *nav = Some(PendingNav::SelectChat { url, id });
        }
        let app_g = app.clone();
        let idle_g = Arc::clone(&state.idle);
        tauri::async_runtime::spawn(async move {
            let _ = idle_g.ensure_gemini(&app_g, false).await;
        });
        return Ok(());
    }

    dispatch_to_gemini(&app, &HostCommand::SelectChat { url, id })
}

#[tauri::command]
pub async fn new_chat(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if status.needs_login {
        return Ok(());
    }
    if let Ok(mut p) = state.pending_prompt.lock() {
        *p = None;
    }
    if let Ok(mut h) = state.history.write() {
        h.clear();
    }
    if let Ok(mut s) = state.stream.write() {
        *s = ActiveStreamState::default();
    }
    if let Ok(mut last) = state.last_chat_url.write() {
        *last = Some(GEMINI_DEFAULT_URL.to_string());
    }

    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if !status.gemini_ready && !status.needs_login {
        if let Ok(mut nav) = state.pending_nav.lock() {
            *nav = Some(PendingNav::NewChat);
        }
        let app_g = app.clone();
        let idle_g = Arc::clone(&state.idle);
        tauri::async_runtime::spawn(async move {
            let _ = idle_g.ensure_gemini(&app_g, false).await;
        });
        return Ok(());
    }

    dispatch_to_gemini(&app, &HostCommand::NewChat)
}

#[tauri::command]
pub async fn read_dropped_files(paths: Vec<String>) -> Result<Vec<FileAttachment>, String> {
    tauri::async_runtime::spawn_blocking(move || read_files_from_paths(&paths))
        .await
        .map_err(|e| format!("Ошибка чтения файлов: {e}"))?
}

#[tauri::command]
pub async fn get_models(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if status.needs_login {
        return Ok(());
    }
    if app.get_webview_window(GEMINI_WINDOW_LABEL).is_none() || !status.gemini_ready {
        state.idle.cancel();
        state.idle.ensure_gemini(&app, false).await?;
        return Ok(());
    }
    dispatch_to_gemini(&app, &HostCommand::GetModels)
}

#[tauri::command]
pub async fn select_model(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
    reasoning_level: Option<String>,
) -> Result<(), String> {
    let is_streaming = state
        .stream
        .read()
        .map(|s| s.is_streaming)
        .unwrap_or(false);
    if is_streaming {
        return Err("Дождитесь завершения ответа перед сменой модели".to_string());
    }
    dispatch_to_gemini(
        &app,
        &HostCommand::SelectModel {
            model_id,
            reasoning_level,
        },
    )
}

#[tauri::command]
pub async fn send_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    text: String,
    attachments: Option<Vec<FileAttachment>>,
) -> Result<String, String> {
    state.idle.cancel();

    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if status.needs_login {
        return Err("Требуется вход в Google".to_string());
    }

    let attachments = attachments.unwrap_or_default();
    let request_id = Uuid::new_v4().to_string();
    let has_attachments = !attachments.is_empty();

    let attach_prefix = if attachments.is_empty() {
        String::new()
    } else if attachments.len() == 1 {
        let a = &attachments[0];
        if a.mime_type.starts_with("image/") {
            "[Изображение]".to_string()
        } else {
            format!("[Файл: {}]", a.name)
        }
    } else {
        let names: Vec<&str> = attachments.iter().map(|a| a.name.as_str()).collect();
        format!("[Файлы ({}): {}]", attachments.len(), names.join(", "))
    };

    let display_user_text = if text.trim().is_empty() && has_attachments {
        attach_prefix
    } else if has_attachments {
        format!("{attach_prefix} {}", text.trim())
    } else {
        text.trim().to_string()
    };

    if let Ok(mut hist) = state.history.write() {
        hist.push(ChatMessage {
            role: "user".to_string(),
            markdown: display_user_text.clone(),
        });
    }

    let is_ready = status.gemini_ready && app.get_webview_window(GEMINI_WINDOW_LABEL).is_some();

    if !is_ready {
        let nav = state.pending_nav.lock().ok().and_then(|mut g| g.take());
        let (target_chat_url, target_chat_id, new_chat) = match nav {
            Some(PendingNav::SelectChat { url, id }) => (Some(url), id, false),
            Some(PendingNav::NewChat) => (None, None, true),
            None => (None, None, false),
        };

        if let Ok(mut st) = state.stream.write() {
            *st = ActiveStreamState {
                request_id: Some(request_id.clone()),
                is_streaming: true,
                markdown: String::new(),
                thinking_status: None,
                stage_label: Some("Запуск Gemini...".to_string()),
                error_text: None,
            };
        }

        if let Ok(mut pending) = state.pending_prompt.lock() {
            *pending = Some(PendingPrompt {
                request_id: request_id.clone(),
                text,
                attachments,
                display_user_text,
                target_chat_url,
                target_chat_id,
                new_chat,
                nav_wait_until: None,
            });
        }

        let app_g = app.clone();
        let idle_g = Arc::clone(&state.idle);
        tauri::async_runtime::spawn(async move {
            let _ = idle_g.ensure_gemini(&app_g, false).await;
        });

        // Watchdog so a stuck wakeup never leaves the UI waiting forever
        let app_wd = app.clone();
        let req_id_wd = request_id.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_secs(WAKE_PROMPT_TIMEOUT_SECS)).await;
            let still_pending = app_wd
                .try_state::<AppState>()
                .and_then(|s| s.pending_prompt.lock().ok().map(|g| {
                    g.as_ref()
                        .map(|p| p.request_id == req_id_wd)
                        .unwrap_or(false)
                }))
                .unwrap_or(false);
            if still_pending {
                fail_pending_prompt(
                    &app_wd,
                    "WAKE_TIMEOUT",
                    "Gemini не ответил при запуске",
                );
            }
        });

        return Ok(request_id);
    }

    if let Ok(mut st) = state.stream.write() {
        *st = ActiveStreamState {
            request_id: Some(request_id.clone()),
            is_streaming: true,
            markdown: String::new(),
            thinking_status: None,
            stage_label: if has_attachments {
                Some("Загрузка файлов...".to_string())
            } else {
                None
            },
            error_text: None,
        };
    }

    if let Err(err) = dispatch_send_prompt(&app, request_id.clone(), text, attachments, 120_000) {
        if let Ok(mut hist) = state.history.write() {
            if hist
                .last()
                .map(|m| m.role == "user" && m.markdown == display_user_text)
                .unwrap_or(false)
            {
                hist.pop();
            }
        }
        if let Ok(mut st) = state.stream.write() {
            if st.request_id.as_deref() == Some(request_id.as_str()) {
                st.is_streaming = false;
                st.request_id = None;
                st.stage_label = None;
                st.error_text = Some(err.clone());
            }
        }
        state.idle.refresh(app);
        return Err(err);
    }
    Ok(request_id)
}

#[tauri::command]
pub async fn abort_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    request_id: String,
) -> Result<(), String> {
    // Check if the prompt is still queued waiting for Gemini wakeup
    let cancelled_pending = state.pending_prompt.lock().ok().and_then(|mut g| {
        if g.as_ref()
            .map(|p| p.request_id == request_id)
            .unwrap_or(false)
        {
            g.take()
        } else {
            None
        }
    });

    if let Ok(mut st) = state.stream.write() {
        st.is_streaming = false;
        st.request_id = None;
        st.stage_label = None;
        st.thinking_status = None;
    }

    if let Some(p) = cancelled_pending {
        if let Ok(mut hist) = state.history.write() {
            if hist
                .last()
                .map(|m| m.role == "user" && m.markdown == p.display_user_text)
                .unwrap_or(false)
            {
                hist.pop();
            }
            let _ = app.emit_to("overlay", "gemini:history", &*hist);
        }
        let _ = app.emit_to(
            "overlay",
            "gemini:done",
            serde_json::json!({
                "request_id": request_id,
                "seq": 0,
                "markdown": "",
                "reason": "aborted"
            }),
        );
        state.idle.refresh(app);
        return Ok(());
    }

    let res = dispatch_to_gemini(&app, &HostCommand::AbortPrompt { request_id });
    state.idle.refresh(app);
    res
}

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> Result<AppConfig, String> {
    state
        .config
        .read()
        .map(|c| c.clone())
        .map_err(|_| "Config lock poisoned".to_string())
}

#[tauri::command]
pub async fn update_config(
    app: AppHandle,
    state: State<'_, AppState>,
    config: AppConfig,
) -> Result<AppConfig, String> {
    let mut config = config;
    if config.idle_unload_secs != 0 && config.idle_unload_secs < 10 {
        config.idle_unload_secs = 30;
    }

    let hotkeys_changed = {
        let prev = state
            .config
            .read()
            .map_err(|_| "Config lock poisoned".to_string())?;
        prev.hotkey_text != config.hotkey_text
    };

    if hotkeys_changed {
        let prev_cfg = state
            .config
            .read()
            .map_err(|_| "Config lock poisoned".to_string())?
            .clone();
        {
            let mut guard = state
                .config
                .write()
                .map_err(|_| "Config lock poisoned".to_string())?;
            *guard = config.clone();
        }
        if let Err(err) = register_hotkeys(&app) {
            if let Ok(mut guard) = state.config.write() {
                *guard = prev_cfg;
            }
            let _ = register_hotkeys(&app);
            return Err(err);
        }
    } else {
        let mut guard = state
            .config
            .write()
            .map_err(|_| "Config lock poisoned".to_string())?;
        *guard = config.clone();
    }

    save_config(&config)?;
    state.idle.refresh(app);
    Ok(config)
}

#[tauri::command]
pub fn get_autostart() -> bool {
    is_autostart_enabled()
}

#[tauri::command]
pub fn set_autostart(enabled: bool) -> Result<bool, String> {
    set_autostart_enabled(enabled)?;
    Ok(enabled)
}

#[tauri::command]
pub fn copy_to_clipboard(text: String) -> Result<(), String> {
    winapi_window::set_clipboard_text(&text)
}
