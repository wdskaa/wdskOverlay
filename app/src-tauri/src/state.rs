use crate::attachments::FileAttachment;
use crate::config::AppConfig;
use crate::hud_window::HudManager;
use crate::idle_manager::IdleManager;
use crate::protocol::{ChatItem, ChatMessage, ModelsState};
use crate::tray_window::TrayWindowManager;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicIsize};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;
use tokio::sync::oneshot;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeStatus {
    pub gemini_ready: bool,
    pub needs_login: bool,
    pub busy: bool,
    #[serde(default)]
    pub sleeping: bool,
    #[serde(default)]
    pub waking: bool,
    pub active_chat_title: Option<String>,
    pub url: Option<String>,
    pub active_request_id: Option<String>,
    #[serde(default)]
    pub active_model_name: Option<String>,
    #[serde(default)]
    pub active_reasoning_level: Option<String>,
    #[serde(default = "default_true_bool")]
    pub is_auto_model: bool,
}

fn default_true_bool() -> bool {
    true
}

impl Default for BridgeStatus {
    fn default() -> Self {
        Self {
            gemini_ready: false,
            needs_login: false,
            busy: false,
            sleeping: false,
            waking: false,
            active_chat_title: None,
            url: None,
            active_request_id: None,
            active_model_name: None,
            active_reasoning_level: None,
            is_auto_model: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ActiveStreamState {
    pub request_id: Option<String>,
    pub is_streaming: bool,
    pub markdown: String,
    pub thinking_status: Option<String>,
    pub stage_label: Option<String>,
    pub error_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OverlayOpenPayload {
    pub mode: String, // "overlay" | "settings"
    pub bridge_status: BridgeStatus,
    pub chats: Vec<ChatItem>,
    pub history: Vec<ChatMessage>,
    pub models: ModelsState,
    pub stream: ActiveStreamState,
    pub hotkey_text: String,
}

#[derive(Debug, Clone)]
pub struct PendingPrompt {
    pub request_id: String,
    pub text: String,
    pub attachments: Vec<FileAttachment>,
    pub display_user_text: String,
    pub target_chat_url: Option<String>,
    pub target_chat_id: Option<String>,
    pub new_chat: bool,
    pub nav_wait_until: Option<Instant>,
}

#[derive(Debug, Clone)]
pub enum PendingNav {
    SelectChat { url: String, id: Option<String> },
    NewChat,
}

pub struct AppState {
    pub config: RwLock<AppConfig>,
    pub exiting: AtomicBool,
    pub prev_hwnd: AtomicIsize,
    pub target_monitor: AtomicIsize,
    pub overlay_visible: AtomicBool,
    pub gemini_window_visible: AtomicBool,
    pub auto_login_prompted: AtomicBool,
    pub auto_login_window_opened: AtomicBool,
    pub webview_ready: AtomicBool,
    pub pending_open: Mutex<Option<OverlayOpenPayload>>,
    pub paint_ack: Mutex<Option<oneshot::Sender<()>>>,
    pub bridge_status: RwLock<BridgeStatus>,
    pub last_chat_url: RwLock<Option<String>>,
    pub chats: RwLock<Vec<ChatItem>>,
    pub history: RwLock<Vec<ChatMessage>>,
    pub history_cache: RwLock<HashMap<String, Vec<ChatMessage>>>,
    pub models: RwLock<ModelsState>,
    pub stream: RwLock<ActiveStreamState>,
    pub pending_prompt: Mutex<Option<PendingPrompt>>,
    pub pending_nav: Mutex<Option<PendingNav>>,
    pub hud: Arc<HudManager>,
    pub tray_window: Arc<TrayWindowManager>,
    pub idle: Arc<IdleManager>,
}

impl AppState {
    pub fn new(config: AppConfig) -> Self {
        Self {
            config: RwLock::new(config),
            exiting: AtomicBool::new(false),
            prev_hwnd: AtomicIsize::new(0),
            target_monitor: AtomicIsize::new(0),
            overlay_visible: AtomicBool::new(false),
            gemini_window_visible: AtomicBool::new(false),
            auto_login_prompted: AtomicBool::new(false),
            auto_login_window_opened: AtomicBool::new(false),
            webview_ready: AtomicBool::new(false),
            pending_open: Mutex::new(None),
            paint_ack: Mutex::new(None),
            bridge_status: RwLock::new(BridgeStatus::default()),
            last_chat_url: RwLock::new(None),
            chats: RwLock::new(Vec::new()),
            history: RwLock::new(Vec::new()),
            history_cache: RwLock::new(HashMap::new()),
            models: RwLock::new(ModelsState {
                is_auto: true,
                ..ModelsState::default()
            }),
            stream: RwLock::new(ActiveStreamState::default()),
            pending_prompt: Mutex::new(None),
            pending_nav: Mutex::new(None),
            hud: Arc::new(HudManager::new()),
            tray_window: Arc::new(TrayWindowManager::new()),
            idle: Arc::new(IdleManager::new()),
        }
    }
}
