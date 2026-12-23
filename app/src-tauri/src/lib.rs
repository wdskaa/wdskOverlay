mod attachments;
mod autostart;
mod commands;
mod config;
mod gemini_host;
mod hotkeys;
mod hud_window;
mod idle_manager;
mod protocol;
mod state;
mod tray;
mod tray_window;
mod winapi_window;

use crate::config::load_or_create_config;
use crate::gemini_host::create_gemini_host;
use crate::hotkeys::register_hotkeys;
use crate::state::AppState;
use crate::tray::setup_tray;
use std::sync::atomic::Ordering;
use tauri::window::Color;
use tauri::{Manager, RunEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let cfg = load_or_create_config();
    let app_state = AppState::new(cfg);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(app_state)
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<AppState>();

            if let Some(win) = app.get_webview_window("overlay") {
                let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
                winapi_window::configure_overlay_exstyle(&win);
                state.idle.mark_overlay_alive();

                let app_for_ev = handle.clone();
                win.on_window_event(move |event| {
                    if matches!(event, WindowEvent::Destroyed) {
                        if let Some(st) = app_for_ev.try_state::<AppState>() {
                            st.idle.on_overlay_destroyed(&app_for_ev);
                        }
                    }
                });
            }

            setup_tray(&handle)?;

            match create_gemini_host(&handle) {
                Ok(()) => state.idle.mark_gemini_alive(),
                Err(err) => {
                    eprintln!("[wdskOverlay] Failed to create embedded gemini-host: {err}");
                }
            }

            if let Err(err) = register_hotkeys(&handle) {
                eprintln!("[wdskOverlay] Failed to register global shortcuts: {err}");
            }

            state.idle.refresh(handle.clone());

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::bridge_event,
            commands::hud_ready,
            commands::tray_resize,
            commands::tray_hide,
            commands::tray_open_overlay,
            commands::tray_open_settings,
            commands::reload_gemini_host,
            commands::quit_app,
            commands::overlay_ready,
            commands::overlay_painted,
            commands::hide_overlay,
            commands::open_gemini_window,
            commands::resize_overlay_height,
            commands::get_bridge_state,
            commands::refresh_chats,
            commands::select_chat,
            commands::new_chat,
            commands::read_dropped_files,
            commands::get_models,
            commands::select_model,
            commands::send_prompt,
            commands::abort_prompt,
            commands::get_config,
            commands::update_config,
            commands::get_autostart,
            commands::set_autostart,
            commands::copy_to_clipboard,
        ])
        .build(tauri::generate_context!())
        .expect("error while building wdskOverlay");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            let exiting = app_handle
                .try_state::<AppState>()
                .map(|s| s.exiting.load(Ordering::SeqCst))
                .unwrap_or(false);
            if !exiting {
                api.prevent_exit();
            }
        }
    });
}
