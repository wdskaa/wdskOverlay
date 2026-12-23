export interface AppConfig {
  hotkey_text: string;
  overlay_width: number;
  overlay_max_height: number;
  idle_unload_secs: number;
}

export interface ChatItem {
  id: string;
  title: string;
  url: string;
}

export interface ChatMessage {
  role: "user" | "model";
  markdown: string;
}

export interface FileAttachment {
  name: string;
  mime_type: string;
  size: number;
  data_base64: string;
}

export interface AttachmentItem extends FileAttachment {
  id: string;
  previewUrl?: string;
}

export interface ReasoningOption {
  id: string;
  label: string;
  selected: boolean;
}

export interface ModelOption {
  id: string;
  name: string;
  description?: string | null;
  selected: boolean;
  disabled?: boolean;
  reasoning_levels: ReasoningOption[];
}

export interface ModelsState {
  active_model_id: string | null;
  active_model_name: string | null;
  active_reasoning_level: string | null;
  trigger_label: string | null;
  is_auto: boolean;
  models: ModelOption[];
}

export interface BridgeStatus {
  gemini_ready: boolean;
  needs_login: boolean;
  busy: boolean;
  sleeping: boolean;
  waking: boolean;
  active_chat_title: string | null;
  url: string | null;
  active_request_id: string | null;
  active_model_name?: string | null;
  active_reasoning_level?: string | null;
  is_auto_model?: boolean;
}

export interface ActiveStreamState {
  request_id: string | null;
  is_streaming: boolean;
  markdown: string;
  thinking_status: string | null;
  stage_label: string | null;
  error_text: string | null;
}

export interface OverlayOpenPayload {
  mode: "overlay" | "settings";
  bridge_status: BridgeStatus;
  chats: ChatItem[];
  history: ChatMessage[];
  models: ModelsState;
  stream: ActiveStreamState;
  hotkey_text: string;
}

export interface AckEvent {
  request_id: string;
  stage: string;
}

export interface StreamChunkEvent {
  request_id: string;
  seq: number;
  markdown: string;
  thinking_status?: string | null;
}

export interface StreamDoneEvent {
  request_id: string;
  seq: number;
  markdown: string;
  reason: string;
}

export interface GeminiErrorEvent {
  request_id?: string | null;
  code: string;
  message: string;
  recoverable?: boolean;
}

export interface HudToastPayload {
  id: number;
  kind: "done" | "error" | string;
  title: string;
  preview: string;
  hotkey: string;
  durationMs: number;
}
