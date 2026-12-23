import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type {
  AckEvent,
  ActiveStreamState,
  AttachmentItem,
  BridgeStatus,
  ChatItem,
  ChatMessage,
  FileAttachment,
  GeminiErrorEvent,
  ModelsState,
  OverlayOpenPayload,
  StreamChunkEvent,
  StreamDoneEvent,
} from "../types/ipc";

const MAX_ATTACHMENTS = 5;

const DEFAULT_STATUS: BridgeStatus = {
  gemini_ready: false,
  needs_login: false,
  busy: false,
  sleeping: false,
  waking: false,
  active_chat_title: null,
  url: null,
  active_request_id: null,
  active_model_name: null,
  active_reasoning_level: null,
  is_auto_model: true,
};

const DEFAULT_MODELS: ModelsState = {
  active_model_id: null,
  active_model_name: null,
  active_reasoning_level: null,
  trigger_label: null,
  is_auto: true,
  models: [],
};

function makeAttachmentId(): string {
  return `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function toAttachmentItem(file: FileAttachment): AttachmentItem {
  const previewUrl = file.mime_type.startsWith("image/")
    ? `data:${file.mime_type};base64,${file.data_base64}`
    : undefined;
  return {
    ...file,
    id: makeAttachmentId(),
    previewUrl,
  };
}

export interface OverlayBridgeState {
  status: BridgeStatus;
  chats: ChatItem[];
  history: ChatMessage[];
  models: ModelsState;
  modelsLoading: boolean;
  attachments: AttachmentItem[];
  isDraggingFiles: boolean;
  isLoadingChat: boolean;
  streamingMarkdown: string;
  isStreaming: boolean;
  thinkingStatus: string | null;
  stageLabel: string | null;
  errorText: string | null;
  hotkeyText: string;
  showSettings: boolean;
  visualPhase: "enter" | "exit";
  openNonce: number;
  setShowSettings: (v: boolean) => void;
  addAttachment: (att: AttachmentItem) => void;
  removeAttachment: (id: string) => void;
  clearFeed: () => void;
  sendPrompt: (text: string) => Promise<void>;
  abortPrompt: () => Promise<void>;
  refreshChats: () => Promise<void>;
  refreshModels: () => Promise<void>;
  selectModel: (modelId: string, reasoningLevel?: string | null) => Promise<void>;
  selectChat: (chat: ChatItem) => Promise<void>;
  createNewChat: () => Promise<void>;
  openGeminiWindow: () => Promise<void>;
  hideOverlay: () => Promise<void>;
}

export function useTauriBridge(): OverlayBridgeState {
  const [status, setStatus] = useState<BridgeStatus>(DEFAULT_STATUS);
  const [chats, setChats] = useState<ChatItem[]>([]);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [models, setModels] = useState<ModelsState>(DEFAULT_MODELS);
  const [modelsLoading, setModelsLoading] = useState<boolean>(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);
  const [isLoadingChat, setIsLoadingChat] = useState<boolean>(false);
  const [streamingMarkdown, setStreamingMarkdown] = useState<string>("");
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [thinkingStatus, setThinkingStatus] = useState<string | null>(null);
  const [stageLabel, setStageLabel] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [hotkeyText, setHotkeyText] = useState<string>("Alt+Q");
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [visualPhase, setVisualPhase] = useState<"enter" | "exit">("enter");
  const [openNonce, setOpenNonce] = useState<number>(0);

  const activeRequestIdRef = useRef<string | null>(null);
  const lastSeqRef = useRef<number>(0);
  const hideTimerRef = useRef<number | null>(null);
  const modelsTimeoutRef = useRef<number | null>(null);
  const attachmentsCountRef = useRef<number>(0);

  useEffect(() => {
    attachmentsCountRef.current = attachments.length;
  }, [attachments.length]);

  const applyStreamSnapshot = useCallback((st: ActiveStreamState) => {
    activeRequestIdRef.current = st.request_id;
    setIsStreaming(st.is_streaming);
    setStreamingMarkdown(st.markdown);
    setThinkingStatus(st.thinking_status);
    setStageLabel(st.stage_label);
    setErrorText(st.error_text);
  }, []);

  const addAttachment = useCallback((att: AttachmentItem) => {
    setAttachments((prev) => {
      if (prev.length >= MAX_ATTACHMENTS) {
        setErrorText(`Можно прикрепить не более ${MAX_ATTACHMENTS} файлов`);
        return prev;
      }
      setErrorText(null);
      return [...prev, att];
    });
  }, []);

  const removeAttachment = useCallback((id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    // Prevent WebView2 from navigating away when files are dragged/dropped
    const preventNav = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener("dragover", preventNav);
    window.addEventListener("drop", preventNav);

    const setup = async () => {
      const u1 = await listen<OverlayOpenPayload>("overlay:open", (ev) => {
        if (hideTimerRef.current !== null) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        const p = ev.payload;
        setStatus(p.bridge_status);
        setHotkeyText(p.hotkey_text || "Alt+Q");
        if (p.chats.length > 0) setChats(p.chats);
        if (p.models) setModels(p.models);
        setHistory(p.history);
        applyStreamSnapshot(p.stream);
        setShowSettings(p.mode === "settings");
        setIsDraggingFiles(false);
        setVisualPhase("enter");
        setOpenNonce((n) => n + 1);

        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            void invoke("overlay_painted");
          });
        });
      });
      unlisteners.push(u1);

      const uClosing = await listen("overlay:closing", () => {
        setVisualPhase("exit");
        setIsDraggingFiles(false);
      });
      unlisteners.push(uClosing);

      const u2 = await listen("overlay:hide", () => {
        setShowSettings(false);
        setIsDraggingFiles(false);
      });
      unlisteners.push(u2);

      const u3 = await listen<BridgeStatus>("bridge:status", (ev) => {
        setStatus(ev.payload);
      });
      unlisteners.push(u3);

      const u4 = await listen<ChatItem[]>("gemini:chats", (ev) => {
        setChats(ev.payload);
      });
      unlisteners.push(u4);

      const u5 = await listen<ChatMessage[]>("gemini:history", (ev) => {
        setHistory(ev.payload);
        setIsLoadingChat(false);
      });
      unlisteners.push(u5);

      const uModels = await listen<ModelsState>("gemini:models", (ev) => {
        if (modelsTimeoutRef.current !== null) {
          window.clearTimeout(modelsTimeoutRef.current);
          modelsTimeoutRef.current = null;
        }
        setModels(ev.payload);
        setModelsLoading(false);
      });
      unlisteners.push(uModels);

      const u6 = await listen<AckEvent>("gemini:ack", (ev) => {
        if (
          activeRequestIdRef.current &&
          ev.payload.request_id !== activeRequestIdRef.current
        ) {
          return;
        }
        if (ev.payload.stage === "submitted") {
          setStageLabel(null);
        } else if (ev.payload.stage === "uploading") {
          setStageLabel("Загрузка файлов...");
        } else if (ev.payload.stage === "sending") {
          setStageLabel("Отправка...");
        }
      });
      unlisteners.push(u6);

      const u7 = await listen<StreamChunkEvent>("gemini:chunk", (ev) => {
        if (
          activeRequestIdRef.current &&
          ev.payload.request_id !== activeRequestIdRef.current
        ) {
          return;
        }
        if (ev.payload.seq < lastSeqRef.current) return;
        lastSeqRef.current = ev.payload.seq;
        setStageLabel(null);
        if (ev.payload.markdown) {
          setThinkingStatus(null);
          setStreamingMarkdown(ev.payload.markdown);
        } else if (ev.payload.thinking_status) {
          setThinkingStatus(ev.payload.thinking_status);
        }
      });
      unlisteners.push(u7);

      const u8 = await listen<StreamDoneEvent>("gemini:done", (ev) => {
        if (
          activeRequestIdRef.current &&
          ev.payload.request_id !== activeRequestIdRef.current
        ) {
          return;
        }
        const finalMd = ev.payload.markdown;
        if (finalMd) {
          setHistory((prev) => [...prev, { role: "model", markdown: finalMd }]);
        }
        setStreamingMarkdown("");
        setIsStreaming(false);
        setThinkingStatus(null);
        setStageLabel(null);
        activeRequestIdRef.current = null;
      });
      unlisteners.push(u8);

      const u9 = await listen<GeminiErrorEvent>("gemini:error", (ev) => {
        if (
          ev.payload.request_id &&
          activeRequestIdRef.current &&
          ev.payload.request_id !== activeRequestIdRef.current
        ) {
          return;
        }
        setErrorText(`${ev.payload.code}: ${ev.payload.message}`);
        setIsStreaming(false);
        setThinkingStatus(null);
        setStageLabel(null);
        activeRequestIdRef.current = null;
      });
      unlisteners.push(u9);

      try {
        const uDrag = await getCurrentWebview().onDragDropEvent((event) => {
          const t = event.payload.type;
          if (t === "enter" || t === "over") {
            setIsDraggingFiles(true);
          } else if (t === "leave") {
            setIsDraggingFiles(false);
          } else if (t === "drop") {
            setIsDraggingFiles(false);
            const paths = event.payload.paths ?? [];
            if (paths.length === 0) return;

            const remaining = MAX_ATTACHMENTS - attachmentsCountRef.current;
            if (remaining <= 0) {
              setErrorText(`Можно прикрепить не более ${MAX_ATTACHMENTS} файлов`);
              return;
            }
            const slice = paths.slice(0, remaining);
            const truncated = paths.length > remaining;

            void invoke<FileAttachment[]>("read_dropped_files", { paths: slice })
              .then((loaded) => {
                const items = loaded.map(toAttachmentItem);
                setAttachments((prev) =>
                  [...prev, ...items].slice(0, MAX_ATTACHMENTS)
                );
                if (truncated) {
                  setErrorText(
                    `Прикреплены первые ${slice.length} из ${paths.length} файлов (лимит ${MAX_ATTACHMENTS})`
                  );
                } else {
                  setErrorText(null);
                }
              })
              .catch((err) => {
                setErrorText(String(err));
              });
          }
        });
        unlisteners.push(uDrag);
      } catch {
        // Ignore in browser preview
      }

      if (disposed) {
        unlisteners.forEach((fn) => fn());
        return;
      }

      try {
        const snap = await invoke<{
          status: BridgeStatus;
          chats: ChatItem[];
          history: ChatMessage[];
          models: ModelsState;
          stream: ActiveStreamState;
          hotkey_text: string;
        }>("get_bridge_state");
        setStatus(snap.status);
        setChats(snap.chats);
        setHistory(snap.history);
        if (snap.models) setModels(snap.models);
        applyStreamSnapshot(snap.stream);
        setHotkeyText(snap.hotkey_text || "Alt+Q");
      } catch {
        // Ignore in browser preview
      }
      await invoke("overlay_ready").catch(() => {});
    };

    void setup();

    return () => {
      disposed = true;
      window.removeEventListener("dragover", preventNav);
      window.removeEventListener("drop", preventNav);
      unlisteners.forEach((fn) => fn());
    };
  }, [applyStreamSnapshot]);

  const clearFeed = useCallback(() => {
    setHistory([]);
    setStreamingMarkdown("");
    setErrorText(null);
    setThinkingStatus(null);
    setStageLabel(null);
  }, []);

  const sendPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed && attachments.length === 0) return;

      const toSend = attachments;
      setAttachments([]);
      setErrorText(null);
      setStreamingMarkdown("");
      setThinkingStatus(null);
      setIsStreaming(true);
      setStageLabel(
        !status.gemini_ready
          ? "Запуск Gemini..."
          : toSend.length > 0
            ? "Загрузка файлов..."
            : null
      );
      lastSeqRef.current = 0;

      const attachPrefix =
        toSend.length === 0
          ? ""
          : toSend.length === 1
            ? toSend[0].mime_type.startsWith("image/")
              ? "[Изображение]"
              : `[Файл: ${toSend[0].name}]`
            : `[Файлы (${toSend.length}): ${toSend.map((a) => a.name).join(", ")}]`;

      const userDisplay =
        !trimmed && attachPrefix
          ? attachPrefix
          : attachPrefix
            ? `${attachPrefix} ${trimmed}`
            : trimmed;
      setHistory((prev) => [...prev, { role: "user", markdown: userDisplay }]);

      try {
        const payloadFiles: FileAttachment[] = toSend.map(
          ({ name, mime_type, size, data_base64 }) => ({
            name,
            mime_type,
            size,
            data_base64,
          })
        );
        const reqId = await invoke<string>("send_prompt", {
          text: trimmed,
          attachments: payloadFiles,
        });
        activeRequestIdRef.current = reqId;
      } catch (err) {
        setHistory((prev) =>
          prev.length > 0 &&
          prev[prev.length - 1].role === "user" &&
          prev[prev.length - 1].markdown === userDisplay
            ? prev.slice(0, -1)
            : prev
        );
        setAttachments(toSend);
        setErrorText(String(err));
        setIsStreaming(false);
        setStageLabel(null);
      }
    },
    [attachments, status.gemini_ready]
  );

  const abortPrompt = useCallback(async () => {
    if (!activeRequestIdRef.current) return;
    const reqId = activeRequestIdRef.current;
    activeRequestIdRef.current = null;
    setIsStreaming(false);
    setThinkingStatus(null);
    setStageLabel(null);
    try {
      await invoke("abort_prompt", { requestId: reqId });
    } catch {
      // ignore
    }
  }, []);

  const refreshChats = useCallback(async () => {
    setErrorText(null);
    try {
      await invoke("refresh_chats");
    } catch (err) {
      setErrorText(String(err));
    }
  }, []);

  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    if (modelsTimeoutRef.current !== null) {
      window.clearTimeout(modelsTimeoutRef.current);
    }
    modelsTimeoutRef.current = window.setTimeout(() => {
      modelsTimeoutRef.current = null;
      setModelsLoading(false);
    }, 5000);
    try {
      await invoke("get_models");
    } catch (err) {
      if (modelsTimeoutRef.current !== null) {
        window.clearTimeout(modelsTimeoutRef.current);
        modelsTimeoutRef.current = null;
      }
      setModelsLoading(false);
      setErrorText(String(err));
    }
  }, []);

  const selectModel = useCallback(
    async (modelId: string, reasoningLevel?: string | null) => {
      setErrorText(null);
      setModelsLoading(true);
      if (modelsTimeoutRef.current !== null) {
        window.clearTimeout(modelsTimeoutRef.current);
      }
      modelsTimeoutRef.current = window.setTimeout(() => {
        modelsTimeoutRef.current = null;
        setModelsLoading(false);
      }, 5000);
      try {
        await invoke("select_model", {
          modelId,
          reasoningLevel: reasoningLevel ?? null,
        });
      } catch (err) {
        if (modelsTimeoutRef.current !== null) {
          window.clearTimeout(modelsTimeoutRef.current);
          modelsTimeoutRef.current = null;
        }
        setModelsLoading(false);
        setErrorText(String(err));
      }
    },
    []
  );

  const selectChat = useCallback(async (chat: ChatItem) => {
    setErrorText(null);
    setHistory([]);
    setIsLoadingChat(true);
    setStreamingMarkdown("");
    setThinkingStatus(null);
    try {
      await invoke("select_chat", { url: chat.url, id: chat.id });
    } catch (err) {
      setIsLoadingChat(false);
      setErrorText(String(err));
    }
  }, []);

  const createNewChat = useCallback(async () => {
    setErrorText(null);
    setHistory([]);
    setIsLoadingChat(false);
    setStreamingMarkdown("");
    setThinkingStatus(null);
    try {
      await invoke("new_chat");
    } catch (err) {
      setErrorText(String(err));
    }
  }, []);

  const openGeminiWindow = useCallback(async () => {
    setShowSettings(false);
    await invoke("open_gemini_window").catch(() => {});
  }, []);

  const hideOverlay = useCallback(async () => {
    setVisualPhase("exit");
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setShowSettings(false);
      void invoke("hide_overlay").catch(() => {});
    }, 155);
  }, []);

  return {
    status,
    chats,
    history,
    models,
    modelsLoading,
    attachments,
    isDraggingFiles,
    isLoadingChat,
    streamingMarkdown,
    isStreaming,
    thinkingStatus,
    stageLabel,
    errorText,
    hotkeyText,
    showSettings,
    visualPhase,
    openNonce,
    setShowSettings,
    addAttachment,
    removeAttachment,
    clearFeed,
    sendPrompt,
    abortPrompt,
    refreshChats,
    refreshModels,
    selectModel,
    selectChat,
    createNewChat,
    openGeminiWindow,
    hideOverlay,
  };
}
