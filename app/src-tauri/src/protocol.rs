use crate::attachments::FileAttachment;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatItem {
    pub id: String,
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ChatMessage {
    pub role: String, // "user" | "model"
    pub markdown: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReasoningOption {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub selected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelOption {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub selected: bool,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default)]
    pub reasoning_levels: Vec<ReasoningOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
pub struct ModelsState {
    #[serde(default)]
    pub active_model_id: Option<String>,
    #[serde(default)]
    pub active_model_name: Option<String>,
    #[serde(default)]
    pub active_reasoning_level: Option<String>,
    #[serde(default)]
    pub trigger_label: Option<String>,
    #[serde(default = "default_true")]
    pub is_auto: bool,
    #[serde(default)]
    pub models: Vec<ModelOption>,
}

/// Events sent from embedded `gemini-host` WebView2 -> Rust via `invoke('bridge_event', { payload })`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BridgeEvent {
    Status {
        #[serde(default)]
        gemini_ready: bool,
        #[serde(default)]
        needs_login: bool,
        #[serde(default)]
        busy: bool,
        #[serde(default)]
        active_chat_title: Option<String>,
        #[serde(default)]
        url: Option<String>,
        #[serde(default)]
        active_request_id: Option<String>,
        #[serde(default)]
        active_model_name: Option<String>,
        #[serde(default)]
        active_reasoning_level: Option<String>,
        #[serde(default)]
        is_auto_model: Option<bool>,
    },
    ChatsList {
        #[serde(default)]
        chats: Vec<ChatItem>,
    },
    History {
        #[serde(default)]
        messages: Vec<ChatMessage>,
    },
    ModelsList {
        #[serde(flatten)]
        state: ModelsState,
    },
    Ack {
        request_id: String,
        stage: String,
    },
    StreamChunk {
        request_id: String,
        #[serde(default)]
        seq: u64,
        #[serde(default)]
        markdown: String,
        #[serde(default)]
        thinking_status: Option<String>,
    },
    StreamDone {
        request_id: String,
        #[serde(default)]
        seq: u64,
        #[serde(default)]
        markdown: String,
        #[serde(default = "default_done_reason")]
        reason: String,
    },
    Error {
        #[serde(default)]
        request_id: Option<String>,
        code: String,
        message: String,
        #[serde(default = "default_true")]
        recoverable: bool,
    },
}

/// Commands dispatched from Rust -> `gemini-host` WebView2 via `webview.eval(...)`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostCommand {
    GetChats,
    GetHistory,
    GetModels,
    SelectModel {
        model_id: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        reasoning_level: Option<String>,
    },
    SelectChat {
        url: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        id: Option<String>,
    },
    NewChat,
    SendPrompt {
        request_id: String,
        text: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        attachments: Vec<FileAttachment>,
        #[serde(skip_serializing_if = "Option::is_none")]
        staged_upload_id: Option<String>,
        timeout_ms: u64,
    },
    AbortPrompt {
        request_id: String,
    },
}

fn default_true() -> bool {
    true
}

fn default_done_reason() -> String {
    "completed".to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_bridge_event_with_thinking_and_history() {
        let raw = r#"{"type":"stream_chunk","request_id":"r1","seq":3,"markdown":"","thinking_status":"Analyzing..."}"#;
        let ev: BridgeEvent = serde_json::from_str(raw).expect("parse chunk");
        match ev {
            BridgeEvent::StreamChunk {
                thinking_status, ..
            } => assert_eq!(thinking_status.as_deref(), Some("Analyzing...")),
            other => panic!("unexpected: {other:?}"),
        }

        let hist = r#"{"type":"history","messages":[{"role":"user","markdown":"hi"},{"role":"model","markdown":"hello"}]}"#;
        let ev2: BridgeEvent = serde_json::from_str(hist).expect("parse history");
        match ev2 {
            BridgeEvent::History { messages } => assert_eq!(messages.len(), 2),
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn parses_models_list_event() {
        let raw = r#"{"type":"models_list","active_model_id":"neon","active_model_name":"Neon","active_reasoning_level":"Высокий","trigger_label":"Neon Высокий","is_auto":false,"models":[{"id":"neon","name":"Neon","selected":true,"reasoning_levels":[{"id":"high","label":"Высокий","selected":true}]}]}"#;
        let ev: BridgeEvent = serde_json::from_str(raw).expect("parse models");
        match ev {
            BridgeEvent::ModelsList { state } => {
                assert_eq!(state.active_model_name.as_deref(), Some("Neon"));
                assert_eq!(state.active_reasoning_level.as_deref(), Some("Высокий"));
                assert!(!state.is_auto);
                assert_eq!(state.models.len(), 1);
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn serializes_host_send_prompt_with_attachments() {
        let cmd = HostCommand::SendPrompt {
            request_id: "r-1".to_string(),
            text: "Explain".to_string(),
            attachments: vec![FileAttachment {
                name: "paste.jpg".to_string(),
                mime_type: "image/jpeg".to_string(),
                size: 3,
                data_base64: "QUJD".to_string(),
            }],
            staged_upload_id: None,
            timeout_ms: 120_000,
        };
        let json = serde_json::to_string(&cmd).expect("serialize");
        assert!(json.contains(r#""type":"send_prompt""#));
        assert!(json.contains(r#""data_base64":"QUJD""#));
    }
}
