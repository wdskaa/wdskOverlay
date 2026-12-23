use crate::attachments::FileAttachment;
use crate::config::gemini_profile_dir;
use crate::hud_window::{extract_preview_line, HudToastPayload};
use crate::protocol::{BridgeEvent, ChatMessage, HostCommand, ModelsState};
use crate::state::{AppState, BridgeStatus, PendingNav};
use crate::tray::update_tray_status;
use std::fs;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use uuid::Uuid;

pub const GEMINI_WINDOW_LABEL: &str = "gemini-host";
pub const GEMINI_DEFAULT_URL: &str = "https://gemini.google.com/app";
const INLINE_ATTACHMENTS_THRESHOLD: usize = 2 * 1024 * 1024;
const STAGE_CHUNK_SIZE: usize = 1024 * 1024;

const CHROME_DESKTOP_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";

pub fn create_gemini_host(app: &AppHandle) -> tauri::Result<()> {
    create_gemini_host_with_url(app, GEMINI_DEFAULT_URL)
}

pub fn create_gemini_host_with_url(app: &AppHandle, start_url: &str) -> tauri::Result<()> {
    let profile_dir = gemini_profile_dir();
    let _ = fs::create_dir_all(&profile_dir);

    let url = start_url
        .parse()
        .unwrap_or_else(|_| GEMINI_DEFAULT_URL.parse().expect("valid static Gemini URL"));

    let app_for_load = app.clone();
    let win = WebviewWindowBuilder::new(app, GEMINI_WINDOW_LABEL, WebviewUrl::External(url))
        .title("wdskOverlay — Gemini")
        .inner_size(1200.0, 850.0)
        .visible(false)
        .skip_taskbar(true)
        .data_directory(profile_dir)
        .additional_browser_args(WEBVIEW_ARGS)
        .user_agent(CHROME_DESKTOP_UA)
        .initialization_script(include_str!("gemini_bridge.js"))
        .on_page_load(move |_window, payload| {
            if matches!(
                payload.event(),
                PageLoadEvent::Finished | PageLoadEvent::Started
            ) {
                let current_url = payload.url().as_str().to_string();
                let host = payload.url().host_str().unwrap_or_default();
                if host.contains("accounts.google.com") {
                    let was_needs_login = app_for_load
                        .try_state::<AppState>()
                        .and_then(|s| s.bridge_status.read().ok().map(|st| st.needs_login))
                        .unwrap_or(false);
                    let status = BridgeStatus {
                        gemini_ready: false,
                        needs_login: true,
                        busy: false,
                        sleeping: false,
                        waking: false,
                        active_chat_title: Some("Требуется вход в Google".to_string()),
                        url: Some(current_url),
                        active_request_id: None,
                        ..BridgeStatus::default()
                    };
                    publish_status(&app_for_load, status);
                    if !was_needs_login {
                        clear_session_cache(&app_for_load);
                    }
                    fail_pending_prompt(
                        &app_for_load,
                        "NEEDS_LOGIN",
                        "Требуется вход в Google",
                    );
                    prompt_login_window_once(&app_for_load);
                } else if host == "gemini.google.com" {
                    if let Some(state) = app_for_load.try_state::<AppState>() {
                        let prev = state
                            .bridge_status
                            .read()
                            .map(|s| s.clone())
                            .unwrap_or_default();
                        let came_from_accounts = prev
                            .url
                            .as_deref()
                            .map(|u| u.contains("accounts.google.com"))
                            .unwrap_or(false);
                        if prev.needs_login && came_from_accounts {
                            publish_status(
                                &app_for_load,
                                BridgeStatus {
                                    gemini_ready: false,
                                    needs_login: false,
                                    busy: false,
                                    sleeping: false,
                                    waking: true,
                                    active_chat_title: None,
                                    url: Some(current_url),
                                    active_request_id: None,
                                    ..BridgeStatus::default()
                                },
                            );
                        }
                    }
                }
            }
        })
        .build()?;

    let win_for_ev = win.clone();
    let app_for_ev = app.clone();
    win.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = win_for_ev.hide();
            let _ = win_for_ev.set_skip_taskbar(true);
            if let Some(state) = app_for_ev.try_state::<AppState>() {
                state.gemini_window_visible.store(false, Ordering::SeqCst);
                state.auto_login_window_opened.store(false, Ordering::SeqCst);
                state.idle.refresh(app_for_ev.clone());
            }
        }
        WindowEvent::Destroyed => {
            if let Some(state) = app_for_ev.try_state::<AppState>() {
                state.idle.on_gemini_destroyed(&app_for_ev);
            }
        }
        _ => {}
    });

    Ok(())
}

pub fn show_gemini_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(GEMINI_WINDOW_LABEL) {
        if let Some(state) = app.try_state::<AppState>() {
            state.gemini_window_visible.store(true, Ordering::SeqCst);
            state.auto_login_window_opened.store(false, Ordering::SeqCst);
        }
        let _ = win.set_skip_taskbar(false);
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

pub fn hide_gemini_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(GEMINI_WINDOW_LABEL) {
        let _ = win.hide();
        let _ = win.set_skip_taskbar(true);
    }
    if let Some(state) = app.try_state::<AppState>() {
        state.gemini_window_visible.store(false, Ordering::SeqCst);
        state.auto_login_window_opened.store(false, Ordering::SeqCst);
    }
}

pub fn prompt_login_window_once(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if state.auto_login_prompted.swap(true, Ordering::SeqCst) {
        return;
    }
    state.idle.cancel();
    show_gemini_window(app);
    state.auto_login_window_opened.store(true, Ordering::SeqCst);

    let hotkey = state
        .config
        .read()
        .map(|c| c.hotkey_text.clone())
        .unwrap_or_else(|_| "Alt+Q".to_string());
    let target_monitor = state.target_monitor.load(Ordering::SeqCst);
    let hud = Arc::clone(&state.hud);
    let app_handle = app.clone();
    let payload = HudToastPayload {
        id: 0,
        kind: "done".to_string(),
        title: "wdskOverlay — Войдите в аккаунт Google".to_string(),
        preview: format!("Авторизуйтесь в окне Gemini и закройте его · {hotkey}"),
        hotkey,
        duration_ms: 7000,
    };
    tauri::async_runtime::spawn(async move {
        hud.show(app_handle, payload, target_monitor).await;
    });
}

pub fn reload_gemini_host(app: &AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window(GEMINI_WINDOW_LABEL)
        .ok_or_else(|| "Окно Gemini не инициализировано".to_string())?;
    win.eval("window.location.href = 'https://gemini.google.com/app';")
        .map_err(|e| format!("Failed to reload gemini-host: {e}"))
}

pub fn dispatch_to_gemini(app: &AppHandle, cmd: &HostCommand) -> Result<(), String> {
    let win = app
        .get_webview_window(GEMINI_WINDOW_LABEL)
        .ok_or_else(|| "Встроенное окно Gemini не инициализировано".to_string())?;

    let raw_json = serde_json::to_string(cmd)
        .map_err(|e| format!("Failed to serialize command: {e}"))?
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");

    let script = format!(
        "if (window.__wdskHandleCommand) {{ window.__wdskHandleCommand({raw_json}); }}"
    );
    win.eval(&script)
        .map_err(|e| format!("Failed to dispatch command to gemini-host: {e}"))
}

pub fn dispatch_send_prompt(
    app: &AppHandle,
    request_id: String,
    text: String,
    attachments: Vec<FileAttachment>,
    timeout_ms: u64,
) -> Result<(), String> {
    let total_b64: usize = attachments.iter().map(|a| a.data_base64.len()).sum();
    if total_b64 <= INLINE_ATTACHMENTS_THRESHOLD {
        return dispatch_to_gemini(
            app,
            &HostCommand::SendPrompt {
                request_id,
                text,
                attachments,
                staged_upload_id: None,
                timeout_ms,
            },
        );
    }

    let win = app
        .get_webview_window(GEMINI_WINDOW_LABEL)
        .ok_or_else(|| "Встроенное окно Gemini не инициализировано".to_string())?;
    let upload_id = Uuid::new_v4().to_string();

    for (idx, att) in attachments.iter().enumerate() {
        let meta = serde_json::json!({
            "upload_id": upload_id,
            "file_index": idx,
            "name": att.name,
            "mime_type": att.mime_type,
            "size": att.size,
        });
        let meta_json = serde_json::to_string(&meta)
            .map_err(|e| format!("Failed to serialize attachment meta: {e}"))?
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029");
        win.eval(&format!(
            "if (window.__wdskStageFileInit) {{ window.__wdskStageFileInit({meta_json}); }}"
        ))
        .map_err(|e| format!("Failed to init staged attachment: {e}"))?;

        let b64 = att.data_base64.as_bytes();
        for chunk in b64.chunks(STAGE_CHUNK_SIZE) {
            let chunk_str = std::str::from_utf8(chunk)
                .map_err(|e| format!("Invalid base64 chunk: {e}"))?;
            let chunk_json = serde_json::json!({
                "upload_id": upload_id,
                "file_index": idx,
                "chunk": chunk_str,
            });
            let payload = serde_json::to_string(&chunk_json)
                .map_err(|e| format!("Failed to serialize chunk: {e}"))?;
            win.eval(&format!(
                "if (window.__wdskStageChunk) {{ window.__wdskStageChunk({payload}); }}"
            ))
            .map_err(|e| format!("Failed to transfer attachment chunk: {e}"))?;
        }
    }

    dispatch_to_gemini(
        app,
        &HostCommand::SendPrompt {
            request_id,
            text,
            attachments: Vec::new(),
            staged_upload_id: Some(upload_id),
            timeout_ms,
        },
    )
}

pub fn clear_session_cache(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    if let Ok(mut c) = state.chats.write() {
        c.clear();
    }
    if let Ok(mut h) = state.history.write() {
        h.clear();
    }
    if let Ok(mut hc) = state.history_cache.write() {
        hc.clear();
    }
    if let Ok(mut last) = state.last_chat_url.write() {
        *last = None;
    }
    let empty_models = ModelsState {
        is_auto: true,
        ..ModelsState::default()
    };
    if let Ok(mut m) = state.models.write() {
        *m = empty_models.clone();
    }
    let _ = app.emit_to("overlay", "gemini:chats", &Vec::<crate::protocol::ChatItem>::new());
    let _ = app.emit_to("overlay", "gemini:history", &Vec::<ChatMessage>::new());
    let _ = app.emit_to("overlay", "gemini:models", &empty_models);
}

pub fn publish_status(app: &AppHandle, status: BridgeStatus) {
    let state = app.state::<AppState>();
    if let Ok(mut guard) = state.bridge_status.write() {
        *guard = status.clone();
    }
    let _ = app.emit_to("overlay", "bridge:status", &status);
    let _ = app.emit_to("tray", "bridge:status", &status);
    update_tray_status(app, &status);
}

pub fn fail_pending_prompt(app: &AppHandle, code: &str, message: &str) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let pending = state.pending_prompt.lock().ok().and_then(|mut g| g.take());
    let Some(p) = pending else {
        return;
    };

    if let Ok(mut st) = state.stream.write() {
        if st.request_id.as_deref() == Some(p.request_id.as_str()) {
            st.is_streaming = false;
            st.request_id = None;
            st.stage_label = None;
            st.thinking_status = None;
            st.error_text = Some(format!("{code}: {message}"));
        }
    }

    let _ = app.emit_to(
        "overlay",
        "gemini:error",
        serde_json::json!({
            "request_id": p.request_id,
            "code": code,
            "message": message,
            "recoverable": true
        }),
    );

    if code == "WAKE_TIMEOUT" {
        let mut st_status = state
            .bridge_status
            .read()
            .map(|s| s.clone())
            .unwrap_or_default();
        if st_status.waking {
            st_status.waking = false;
            publish_status(app, st_status);
        }
    }

    state.idle.refresh(app.clone());
}

pub fn flush_pending_actions(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let status = state
        .bridge_status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default();
    if !status.gemini_ready || status.needs_login {
        return;
    }

    // 1. Flush standalone pending navigation if no pending prompt owns it
    let nav = state.pending_nav.lock().ok().and_then(|mut g| g.take());
    if let Some(nav_cmd) = nav {
        match nav_cmd {
            PendingNav::SelectChat { url, id } => {
                if status.url.as_deref() != Some(url.as_str()) {
                    let _ = dispatch_to_gemini(app, &HostCommand::SelectChat { url, id });
                    return;
                }
            }
            PendingNav::NewChat => {
                let _ = dispatch_to_gemini(app, &HostCommand::NewChat);
                return;
            }
        }
    }

    // 2. Check if pending prompt needs a chat switch first, or is waiting for SPA nav settle
    let nav_for_prompt: Option<HostCommand> = {
        let Ok(mut guard) = state.pending_prompt.lock() else {
            return;
        };
        if let Some(p) = guard.as_mut() {
            if let Some(until) = p.nav_wait_until {
                if Instant::now() < until {
                    return;
                }
                p.nav_wait_until = None;
            }
            if p.new_chat {
                p.new_chat = false;
                p.target_chat_url = None;
                p.target_chat_id = None;
                p.nav_wait_until = Some(Instant::now() + Duration::from_millis(700));
                Some(HostCommand::NewChat)
            } else if let Some(target_url) = p.target_chat_url.take() {
                let target_id = p.target_chat_id.take();
                if status.url.as_deref() != Some(target_url.as_str()) {
                    p.nav_wait_until = Some(Instant::now() + Duration::from_millis(700));
                    Some(HostCommand::SelectChat {
                        url: target_url,
                        id: target_id,
                    })
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        }
    };

    if let Some(cmd) = nav_for_prompt {
        let _ = dispatch_to_gemini(app, &cmd);
        let app_clone = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(Duration::from_millis(720)).await;
            flush_pending_actions(&app_clone);
        });
        return;
    }

    // 3. Dispatch the queued prompt
    let prompt = state.pending_prompt.lock().ok().and_then(|mut g| g.take());
    let Some(p) = prompt else {
        return;
    };

    let has_attachments = !p.attachments.is_empty();
    let stage = if has_attachments {
        "Загрузка файлов..."
    } else {
        "Отправка..."
    };

    if let Ok(mut st) = state.stream.write() {
        if st.request_id.as_deref() == Some(p.request_id.as_str()) {
            st.stage_label = Some(stage.to_string());
        }
    }
    let _ = app.emit_to(
        "overlay",
        "gemini:ack",
        serde_json::json!({
            "request_id": p.request_id,
            "stage": if has_attachments { "uploading" } else { "sending" }
        }),
    );

    if let Err(err) = dispatch_send_prompt(
        app,
        p.request_id.clone(),
        p.text,
        p.attachments,
        120_000,
    ) {
        if let Ok(mut st) = state.stream.write() {
            if st.request_id.as_deref() == Some(p.request_id.as_str()) {
                st.is_streaming = false;
                st.request_id = None;
                st.stage_label = None;
                st.error_text = Some(err.clone());
            }
        }
        let _ = app.emit_to(
            "overlay",
            "gemini:error",
            serde_json::json!({
                "request_id": p.request_id,
                "code": "DISPATCH_FAILED",
                "message": err,
                "recoverable": true
            }),
        );
        state.idle.refresh(app.clone());
    }
}

fn notify_hud_if_hidden(app: &AppHandle, kind: &str, title: String, preview: String) {
    let state = app.state::<AppState>();
    if state.overlay_visible.load(Ordering::SeqCst) {
        return;
    }
    let hotkey = state
        .config
        .read()
        .map(|c| c.hotkey_text.clone())
        .unwrap_or_else(|_| "Alt+Q".to_string());
    let target_monitor = state.target_monitor.load(Ordering::SeqCst);
    let hud = Arc::clone(&state.hud);
    let app_handle = app.clone();

    let payload = HudToastPayload {
        id: 0,
        kind: kind.to_string(),
        title,
        preview,
        hotkey,
        duration_ms: 4200,
    };

    tauri::async_runtime::spawn(async move {
        hud.show(app_handle, payload, target_monitor).await;
    });
}

pub fn handle_bridge_event(app: &AppHandle, ev: BridgeEvent) {
    let state = app.state::<AppState>();
    match ev {
        BridgeEvent::Status {
            gemini_ready,
            needs_login,
            busy,
            active_chat_title,
            url,
            active_request_id,
            active_model_name,
            active_reasoning_level,
            is_auto_model,
        } => {
            if !needs_login {
                if let Some(ref u) = url {
                    if u.starts_with("https://gemini.google.com/") {
                        if let Ok(mut guard) = state.last_chat_url.write() {
                            *guard = Some(u.clone());
                        }
                    }
                }
            }

            let prev_status = state
                .bridge_status
                .read()
                .map(|s| s.clone())
                .unwrap_or_default();
            let prev_waking = prev_status.waking;
            let waking = !gemini_ready && !needs_login && prev_waking;

            let (resolved_model_name, resolved_reasoning, resolved_is_auto) = if needs_login {
                (None, None, true)
            } else {
                let is_auto = is_auto_model.unwrap_or(prev_status.is_auto_model);
                let model_name = active_model_name.or(prev_status.active_model_name);
                let reasoning = if is_auto {
                    None
                } else {
                    active_reasoning_level.or(prev_status.active_reasoning_level)
                };
                (model_name, reasoning, is_auto)
            };

            publish_status(
                app,
                BridgeStatus {
                    gemini_ready,
                    needs_login,
                    busy,
                    sleeping: false,
                    waking,
                    active_chat_title,
                    url,
                    active_request_id,
                    active_model_name: resolved_model_name,
                    active_reasoning_level: resolved_reasoning,
                    is_auto_model: resolved_is_auto,
                },
            );

            if needs_login {
                if !prev_status.needs_login {
                    clear_session_cache(app);
                }
                fail_pending_prompt(app, "NEEDS_LOGIN", "Требуется вход в Google");
                prompt_login_window_once(app);
            } else if gemini_ready {
                let was_prompted = state.auto_login_prompted.swap(false, Ordering::SeqCst);
                if prev_status.needs_login || was_prompted {
                    if state.auto_login_window_opened.swap(false, Ordering::SeqCst) {
                        hide_gemini_window(app);
                    }
                    let hotkey = state
                        .config
                        .read()
                        .map(|c| c.hotkey_text.clone())
                        .unwrap_or_else(|_| "Alt+Q".to_string());
                    let target_monitor = state.target_monitor.load(Ordering::SeqCst);
                    let hud = Arc::clone(&state.hud);
                    let app_handle = app.clone();
                    let payload = HudToastPayload {
                        id: 0,
                        kind: "done".to_string(),
                        title: "Вход в Google выполнен".to_string(),
                        preview: format!("Gemini готов к работе · {hotkey}"),
                        hotkey,
                        duration_ms: 4200,
                    };
                    tauri::async_runtime::spawn(async move {
                        hud.show(app_handle, payload, target_monitor).await;
                    });
                    let _ = dispatch_to_gemini(app, &HostCommand::GetChats);
                    let _ = dispatch_to_gemini(app, &HostCommand::GetModels);
                    state.idle.refresh(app.clone());
                }
                flush_pending_actions(app);
                if prev_waking {
                    state.idle.refresh(app.clone());
                }
            }
        }
        BridgeEvent::ModelsList { state: models_state } => {
            if let Ok(mut guard) = state.models.write() {
                *guard = models_state.clone();
            }
            let updated_status = {
                let mut cur = state
                    .bridge_status
                    .read()
                    .map(|s| s.clone())
                    .unwrap_or_default();
                cur.active_model_name = models_state.active_model_name.clone();
                cur.active_reasoning_level = if models_state.is_auto {
                    None
                } else {
                    models_state.active_reasoning_level.clone()
                };
                cur.is_auto_model = models_state.is_auto;
                cur
            };
            publish_status(app, updated_status);
            let _ = app.emit_to("overlay", "gemini:models", &models_state);
        }
        BridgeEvent::ChatsList { chats } => {
            if let Ok(mut guard) = state.chats.write() {
                *guard = chats.clone();
            }
            let _ = app.emit_to("overlay", "gemini:chats", &chats);
        }
        BridgeEvent::History { mut messages } => {
            let gemini_ready = state
                .bridge_status
                .read()
                .map(|s| s.gemini_ready)
                .unwrap_or(false);
            let pending_is_new_chat = state
                .pending_nav
                .lock()
                .map(|g| matches!(*g, Some(PendingNav::NewChat)))
                .unwrap_or(false);
            let existing_non_empty = state
                .history
                .read()
                .map(|h| !h.is_empty())
                .unwrap_or(false);

            // Ignore early empty DOM snapshots while waking up so cached history isn't wiped
            if messages.is_empty() && !gemini_ready && existing_non_empty && !pending_is_new_chat {
                return;
            }

            // Protect optimistic user message from pending_prompt / active stream
            let pending_info = state.pending_prompt.lock().ok().and_then(|g| {
                g.as_ref().map(|p| {
                    (
                        p.new_chat || p.target_chat_url.is_some(),
                        p.display_user_text.clone(),
                    )
                })
            });

            if let Some((waiting_nav, user_text)) = pending_info {
                if waiting_nav {
                    return;
                }
                let already_present = messages
                    .last()
                    .map(|m| m.role == "user" && m.markdown == user_text)
                    .unwrap_or(false);
                if !already_present {
                    messages.push(ChatMessage {
                        role: "user".to_string(),
                        markdown: user_text,
                    });
                }
            } else if state
                .stream
                .read()
                .map(|s| s.is_streaming)
                .unwrap_or(false)
            {
                // Keep optimistic last user message while stream just started and DOM hasn't rendered it yet
                let last_cached_user = state.history.read().ok().and_then(|h| {
                    h.last()
                        .filter(|m| m.role == "user")
                        .map(|m| m.markdown.clone())
                });
                if let Some(user_text) = last_cached_user {
                    let already_present = messages
                        .last()
                        .map(|m| m.role == "user" && m.markdown == user_text)
                        .unwrap_or(false);
                    if !already_present {
                        messages.push(ChatMessage {
                            role: "user".to_string(),
                            markdown: user_text,
                        });
                    }
                }
            }

            if let Ok(mut guard) = state.history.write() {
                *guard = messages.clone();
            }
            if !messages.is_empty() {
                let cur_url = state
                    .bridge_status
                    .read()
                    .ok()
                    .and_then(|s| s.url.clone())
                    .or_else(|| state.last_chat_url.read().ok().and_then(|u| u.clone()));
                if let Some(u) = cur_url {
                    if u.starts_with("https://gemini.google.com/app/") {
                        if let Ok(mut cache) = state.history_cache.write() {
                            if cache.len() > 30 && !cache.contains_key(&u) {
                                cache.clear();
                            }
                            cache.insert(u, messages.clone());
                        }
                    }
                }
            }
            let _ = app.emit_to("overlay", "gemini:history", &messages);
        }
        BridgeEvent::Ack { request_id, stage } => {
            if let Ok(mut st) = state.stream.write() {
                if st.request_id.as_deref() == Some(request_id.as_str()) {
                    if stage == "submitted" {
                        st.stage_label = None;
                    }
                }
            }
            let _ = app.emit_to(
                "overlay",
                "gemini:ack",
                serde_json::json!({ "request_id": request_id, "stage": stage }),
            );
        }
        BridgeEvent::StreamChunk {
            request_id,
            seq,
            markdown,
            thinking_status,
        } => {
            if let Ok(mut st) = state.stream.write() {
                if st.request_id.is_none() || st.request_id.as_deref() == Some(request_id.as_str())
                {
                    st.is_streaming = true;
                    st.stage_label = None;
                    if !markdown.is_empty() {
                        st.markdown = markdown.clone();
                        st.thinking_status = None;
                    } else if thinking_status.is_some() {
                        st.thinking_status = thinking_status.clone();
                    }
                }
            }
            let _ = app.emit_to(
                "overlay",
                "gemini:chunk",
                serde_json::json!({
                    "request_id": request_id,
                    "seq": seq,
                    "markdown": markdown,
                    "thinking_status": thinking_status
                }),
            );
        }
        BridgeEvent::StreamDone {
            request_id,
            seq,
            markdown,
            reason,
        } => {
            let final_md = {
                let mut st = state.stream.write().unwrap();
                let resolved = if !markdown.is_empty() {
                    markdown.clone()
                } else {
                    st.markdown.clone()
                };
                st.is_streaming = false;
                st.request_id = None;
                st.stage_label = None;
                st.thinking_status = None;
                st.markdown.clear();
                resolved
            };

            if !final_md.is_empty() {
                if let Ok(mut hist) = state.history.write() {
                    hist.push(ChatMessage {
                        role: "model".to_string(),
                        markdown: final_md.clone(),
                    });
                    let cur_url = state
                        .bridge_status
                        .read()
                        .ok()
                        .and_then(|s| s.url.clone());
                    if let Some(u) = cur_url {
                        if u.starts_with("https://gemini.google.com/app/") {
                            if let Ok(mut cache) = state.history_cache.write() {
                                cache.insert(u, hist.clone());
                            }
                        }
                    }
                }
            }

            let _ = app.emit_to(
                "overlay",
                "gemini:done",
                serde_json::json!({
                    "request_id": request_id,
                    "seq": seq,
                    "markdown": final_md,
                    "reason": reason
                }),
            );

            if reason != "aborted" {
                let hotkey = state
                    .config
                    .read()
                    .map(|c| c.hotkey_text.clone())
                    .unwrap_or_else(|_| "Alt+Q".to_string());
                notify_hud_if_hidden(
                    app,
                    "done",
                    format!("Gemini ответил · {hotkey}"),
                    extract_preview_line(&final_md),
                );
            }

            state.idle.refresh(app.clone());
        }
        BridgeEvent::Error {
            request_id,
            code,
            message,
            recoverable,
        } => {
            if let Ok(mut st) = state.stream.write() {
                st.is_streaming = false;
                st.request_id = None;
                st.stage_label = None;
                st.thinking_status = None;
                st.error_text = Some(format!("{code}: {message}"));
            }
            let _ = app.emit_to(
                "overlay",
                "gemini:error",
                serde_json::json!({
                    "request_id": request_id,
                    "code": code,
                    "message": message,
                    "recoverable": recoverable
                }),
            );
            let hotkey = state
                .config
                .read()
                .map(|c| c.hotkey_text.clone())
                .unwrap_or_else(|_| "Alt+Q".to_string());
            notify_hud_if_hidden(
                app,
                "error",
                format!("Ошибка Gemini · {hotkey}"),
                message,
            );

            state.idle.refresh(app.clone());
        }
    }
}
