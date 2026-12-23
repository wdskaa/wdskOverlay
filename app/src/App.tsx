import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Upload } from "lucide-react";
import { useTauriBridge } from "./hooks/useTauriBridge";
import { TopBar } from "./components/TopBar";
import { ChatDrawer } from "./components/ChatSelector";
import { ModelPickerDrawer } from "./components/ModelPickerDrawer";
import { PromptInput } from "./components/PromptInput";
import { ChatFeed } from "./components/ChatFeed";
import { SettingsModal } from "./components/SettingsModal";
import {
  formatChatFeedModel,
  formatModelPickerButton,
} from "./utils/modelFormat";

const GLOW_PAD_TOTAL = 36; // 18px top + 18px bottom transparent glow margin
const MAX_CARD_HEIGHT = 600;
const MIN_CARD_HEIGHT = 104;

export function App() {
  const bridge = useTauriBridge();
  const [chatsOpen, setChatsOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const topBarWrapRef = useRef<HTMLDivElement | null>(null);
  const drawerWrapRef = useRef<HTMLDivElement | null>(null);
  const modelDrawerWrapRef = useRef<HTMLDivElement | null>(null);
  const feedContentRef = useRef<HTMLDivElement | null>(null);
  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  const settingsWrapRef = useRef<HTMLDivElement | null>(null);

  const hasFeed =
    bridge.history.length > 0 ||
    bridge.isLoadingChat ||
    Boolean(bridge.streamingMarkdown) ||
    bridge.isStreaming ||
    Boolean(bridge.errorText);

  const chatModelLabel = formatChatFeedModel(bridge.status);
  const modelButtonLabel = formatModelPickerButton(bridge.status, bridge.models);

  // Always reset drawers on re-open or closing so Alt+Q never leaves stale expanded state
  useEffect(() => {
    setChatsOpen(false);
    setModelMenuOpen(false);
  }, [bridge.openNonce]);

  useEffect(() => {
    if (bridge.visualPhase === "exit") {
      setChatsOpen(false);
      setModelMenuOpen(false);
    }
  }, [bridge.visualPhase]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (modelMenuOpen) {
          setModelMenuOpen(false);
        } else if (chatsOpen) {
          setChatsOpen(false);
        } else if (bridge.showSettings) {
          bridge.setShowSettings(false);
        } else {
          void bridge.hideOverlay();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    modelMenuOpen,
    chatsOpen,
    bridge.showSettings,
    bridge.setShowSettings,
    bridge.hideOverlay,
  ]);

  useEffect(() => {
    if (!modelMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        modelDrawerWrapRef.current?.contains(target) ||
        inputWrapRef.current?.contains(target)
      ) {
        return;
      }
      setModelMenuOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [modelMenuOpen]);

  useEffect(() => {
    let rafId = 0;
    const syncHeight = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        let cardH: number;
        if (bridge.showSettings) {
          const sh = settingsWrapRef.current
            ? Math.ceil(settingsWrapRef.current.scrollHeight)
            : 280;
          cardH = sh + 6;
        } else {
          const topH = topBarWrapRef.current
            ? Math.ceil(topBarWrapRef.current.getBoundingClientRect().height)
            : 42;
          const drawerH = drawerWrapRef.current
            ? Math.ceil(drawerWrapRef.current.getBoundingClientRect().height)
            : 0;
          const modelDrawerH = modelDrawerWrapRef.current
            ? Math.ceil(modelDrawerWrapRef.current.getBoundingClientRect().height)
            : 0;
          const inputH = inputWrapRef.current
            ? Math.ceil(inputWrapRef.current.getBoundingClientRect().height)
            : 60;
          const feedH =
            hasFeed && feedContentRef.current
              ? Math.ceil(feedContentRef.current.scrollHeight) + 28
              : 0;
          cardH = topH + drawerH + modelDrawerH + feedH + inputH + 6;
        }
        const clampedCard = Math.min(
          Math.max(cardH, MIN_CARD_HEIGHT),
          MAX_CARD_HEIGHT
        );
        void invoke("resize_overlay_height", {
          height: clampedCard + GLOW_PAD_TOTAL,
        }).catch(() => {});
      });
    };

    const ro = new ResizeObserver(syncHeight);
    if (topBarWrapRef.current) ro.observe(topBarWrapRef.current);
    if (drawerWrapRef.current) ro.observe(drawerWrapRef.current);
    if (modelDrawerWrapRef.current) ro.observe(modelDrawerWrapRef.current);
    if (feedContentRef.current) ro.observe(feedContentRef.current);
    if (inputWrapRef.current) ro.observe(inputWrapRef.current);
    if (settingsWrapRef.current) ro.observe(settingsWrapRef.current);
    syncHeight();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [
    bridge.showSettings,
    hasFeed,
    chatsOpen,
    modelMenuOpen,
    bridge.models.models.length,
    bridge.history.length,
    bridge.streamingMarkdown,
    bridge.attachments.length,
    bridge.isStreaming,
    bridge.thinkingStatus,
    bridge.errorText,
  ]);

  const animClass =
    bridge.visualPhase === "exit" ? "wdsk-overlay-exit" : "wdsk-overlay-enter";

  const handleToggleModelMenu = () => {
    setChatsOpen(false);
    setModelMenuOpen((prev) => {
      const next = !prev;
      if (next) {
        void bridge.refreshModels();
      }
      return next;
    });
  };

  return (
    <div className="w-screen h-screen p-[18px] bg-transparent overflow-hidden box-border">
      <div
        key={`overlay-${bridge.openNonce}`}
        className={`relative w-full h-full p-[1px] rounded-[18px] aurora-shell box-border ${animClass}`}
      >
        <div className="relative w-full h-full flex flex-col rounded-[17px] aurora-surface overflow-hidden box-border">
          {bridge.isDraggingFiles && !bridge.showSettings && (
            <div className="absolute inset-0 z-50 flex items-center justify-center rounded-[17px] bg-[#0B0F1A]/80 backdrop-blur-md border-2 border-dashed border-[#38BDF8]/75 pointer-events-none">
              <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-white/[0.06] border border-white/[0.14] shadow-[0_0_24px_rgba(56,189,248,0.28)]">
                <Upload className="w-4 h-4 text-[#2EF2A5]" />
                <span className="text-xs font-medium text-zinc-100">
                  Отпусти файлы, чтобы прикрепить
                </span>
              </div>
            </div>
          )}

          {bridge.showSettings ? (
            <div ref={settingsWrapRef} className="w-full">
              <SettingsModal onClose={() => bridge.setShowSettings(false)} />
            </div>
          ) : (
            <>
              <div ref={topBarWrapRef} className="shrink-0">
                <TopBar
                  status={bridge.status}
                  chats={bridge.chats}
                  chatsOpen={chatsOpen}
                  onToggleChats={() => {
                    setModelMenuOpen(false);
                    setChatsOpen((v) => !v);
                  }}
                  onNewChat={() => {
                    setChatsOpen(false);
                    setModelMenuOpen(false);
                    void bridge.createNewChat();
                  }}
                  onRefreshChats={() => void bridge.refreshChats()}
                  onOpenGeminiWindow={() => void bridge.openGeminiWindow()}
                  onOpenSettings={() => {
                    setChatsOpen(false);
                    setModelMenuOpen(false);
                    bridge.setShowSettings(true);
                  }}
                  onClose={() => void bridge.hideOverlay()}
                />
              </div>

              <div ref={drawerWrapRef} className="shrink-0">
                <ChatDrawer
                  open={chatsOpen}
                  chats={bridge.chats}
                  activeUrl={bridge.status.url ?? ""}
                  onSelect={(c) => void bridge.selectChat(c)}
                  onClose={() => setChatsOpen(false)}
                />
              </div>

              <ChatFeed
                history={bridge.history}
                modelLabel={chatModelLabel}
                isLoadingChat={bridge.isLoadingChat}
                streamingMarkdown={bridge.streamingMarkdown}
                isStreaming={bridge.isStreaming}
                thinkingStatus={bridge.thinkingStatus}
                stageLabel={bridge.stageLabel}
                errorText={bridge.errorText}
                contentRef={feedContentRef}
              />

              <div ref={modelDrawerWrapRef} className="shrink-0">
                <ModelPickerDrawer
                  open={modelMenuOpen}
                  loading={bridge.modelsLoading}
                  modelsState={bridge.models}
                  onRefresh={() => void bridge.refreshModels()}
                  onSelect={(modelId, reasoningLevel) =>
                    void bridge.selectModel(modelId, reasoningLevel)
                  }
                  onClose={() => setModelMenuOpen(false)}
                />
              </div>

              <div ref={inputWrapRef} className="shrink-0 mt-auto">
                <PromptInput
                  openNonce={bridge.openNonce}
                  disabled={bridge.status.needs_login}
                  isStreaming={bridge.isStreaming}
                  hasFeed={hasFeed}
                  attachments={bridge.attachments}
                  modelLabel={modelButtonLabel}
                  modelMenuOpen={modelMenuOpen}
                  modelDisabled={bridge.status.needs_login}
                  onToggleModelMenu={handleToggleModelMenu}
                  onAddAttachment={bridge.addAttachment}
                  onRemoveAttachment={bridge.removeAttachment}
                  onSubmit={(t) => {
                    setChatsOpen(false);
                    setModelMenuOpen(false);
                    void bridge.sendPrompt(t);
                  }}
                  onAbort={() => void bridge.abortPrompt()}
                  onEscape={() => {
                    if (modelMenuOpen) {
                      setModelMenuOpen(false);
                    } else {
                      void bridge.hideOverlay();
                    }
                  }}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
