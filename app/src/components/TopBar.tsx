import { ExternalLink, LogIn, Plus, RefreshCw, Settings, X } from "lucide-react";
import type { BridgeStatus, ChatItem } from "../types/ipc";
import { formatTopBarStatusModel } from "../utils/modelFormat";
import { ChatSelectorTrigger } from "./ChatSelector";

interface TopBarProps {
  status: BridgeStatus;
  chats: ChatItem[];
  chatsOpen: boolean;
  onToggleChats: () => void;
  onNewChat: () => void;
  onRefreshChats: () => void;
  onOpenGeminiWindow: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

export function TopBar({
  status,
  chats,
  chatsOpen,
  onToggleChats,
  onNewChat,
  onRefreshChats,
  onOpenGeminiWindow,
  onOpenSettings,
  onClose,
}: TopBarProps) {
  const dotClass = status.needs_login
    ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.85)]"
    : status.busy
      ? "bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,0.9)]"
      : status.waking
        ? "bg-amber-300 animate-pulse shadow-[0_0_8px_rgba(252,211,77,0.8)]"
        : status.sleeping
          ? "bg-indigo-400/70"
          : status.gemini_ready
            ? "bg-[#2EF2A5] shadow-[0_0_8px_rgba(46,242,165,0.85)]"
            : "bg-zinc-500";

  const statusText = status.needs_login
    ? "Нужен вход"
    : status.busy
      ? "Думает"
      : status.waking
        ? "Просыпается..."
        : status.sleeping
          ? "Спит"
          : status.gemini_ready
            ? formatTopBarStatusModel(status)
            : "Загрузка...";

  return (
    <div
      data-tauri-drag-region
      className="flex items-center gap-1.5 px-3.5 py-2 border-b border-white/[0.07] text-xs shrink-0 select-none"
    >
      <div
        data-tauri-drag-region
        className="flex items-center gap-1.5 shrink-0 pr-1 cursor-grab active:cursor-grabbing"
        title={status.url ?? statusText}
      >
        <span className={`w-2 h-2 rounded-full pointer-events-none ${dotClass}`} />
        <span className="text-zinc-200 font-medium tracking-tight pointer-events-none">
          {statusText}
        </span>
      </div>

      <div className="h-3.5 w-px bg-white/[0.09] shrink-0" />

      {status.needs_login ? (
        <div
          data-tauri-drag-region
          className="flex-1 flex items-center justify-between gap-2 min-w-0"
        >
          <span className="text-zinc-400 truncate pointer-events-none">
            Войдите один раз в Google
          </span>
          <button
            type="button"
            onClick={onOpenGeminiWindow}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg aurora-btn-primary text-[#090C12] font-semibold transition shrink-0 cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Войти в Google</span>
          </button>
        </div>
      ) : (
        <>
          <ChatSelectorTrigger
            chats={chats}
            activeUrl={status.url ?? ""}
            activeTitle={status.active_chat_title ?? "Новый чат"}
            disabled={status.needs_login}
            open={chatsOpen}
            onToggle={onToggleChats}
          />

          <button
            type="button"
            onClick={onNewChat}
            disabled={status.needs_login}
            className="p-1.5 rounded-lg bg-[#2EF2A5]/12 hover:bg-[#2EF2A5]/22 text-[#2EF2A5] border border-[#2EF2A5]/25 disabled:opacity-40 transition shrink-0 cursor-pointer"
            title="Новый чат"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onRefreshChats}
            disabled={!status.gemini_ready}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] disabled:opacity-40 transition cursor-pointer"
            title="Обновить чаты и историю"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onOpenGeminiWindow}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition cursor-pointer"
            title="Открыть окно Gemini"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </>
      )}

      <button
        type="button"
        onClick={onOpenSettings}
        className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] transition cursor-pointer"
        title="Настройки хоткея"
      >
        <Settings className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onClose}
        className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.07] transition cursor-pointer"
        title="Скрыть (Esc)"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
