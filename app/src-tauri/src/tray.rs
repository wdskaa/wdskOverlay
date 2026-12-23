use crate::state::{AppState, BridgeStatus};
use crate::winapi_window::RectPx;
use std::sync::Arc;
use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub const TRAY_ID: &str = "main-tray";
const TRAY_ICON_PNG: &[u8] = include_bytes!("../icons/32x32.png");

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let icon = Image::from_bytes(TRAY_ICON_PNG)?;

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("wdskOverlay — Загрузка Gemini...")
        .on_tray_icon_event(|tray, event| {
            let app = tray.app_handle().clone();
            if let TrayIconEvent::Click {
                button: MouseButton::Left | MouseButton::Right,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                let tray_rect = match (rect.position, rect.size) {
                    (tauri::Position::Physical(p), tauri::Size::Physical(s)) => Some(RectPx {
                        x: p.x,
                        y: p.y,
                        width: s.width as i32,
                        height: s.height as i32,
                    }),
                    _ => None,
                };
                tauri::async_runtime::spawn(async move {
                    let Some(state) = app.try_state::<AppState>() else {
                        return;
                    };
                    let mgr = Arc::clone(&state.tray_window);
                    mgr.toggle(app.clone(), tray_rect).await;
                });
            }
        })
        .build(app)?;

    Ok(())
}

pub fn update_tray_status(app: &AppHandle, status: &BridgeStatus) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let tooltip = if status.sleeping {
        "wdskOverlay — Спит (экономия RAM)"
    } else if status.waking {
        "wdskOverlay — Просыпается..."
    } else if status.needs_login {
        "wdskOverlay — Требуется вход в Google"
    } else if status.busy {
        "wdskOverlay — Gemini думает..."
    } else if status.gemini_ready {
        "wdskOverlay — Gemini готов"
    } else {
        "wdskOverlay — Загрузка Gemini..."
    };
    let _ = tray.set_tooltip(Some(tooltip));
}
