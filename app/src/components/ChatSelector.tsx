import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, MessageSquare, Search } from "lucide-react";
import type { ChatItem } from "../types/ipc";

interface ChatSelectorTriggerProps {
  chats: ChatItem[];
  activeUrl: string;
  activeTitle: string;
  disabled: boolean;
  open: boolean;
  onToggle: () => void;
}

export function ChatSelectorTrigger({
  chats,
  activeUrl,
  activeTitle,
  disabled,
  open,
  onToggle,
}: ChatSelectorTriggerProps) {
  const activeChat = chats.find((c) => c.url === activeUrl);
  const displayLabel = activeChat?.title || activeTitle || "Новый чат";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onToggle}
      className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.07] border transition text-xs text-zinc-200 cursor-pointer disabled:opacity-40 ${
        open ? "border-[#38BDF8]/55 bg-white/[0.07]" : "border-white/[0.08]"
      }`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <MessageSquare className="w-3 h-3 text-[#38BDF8]/85 shrink-0" />
        <span className="truncate">{displayLabel}</span>
      </div>
      <ChevronDown
        className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform duration-200 ${
          open ? "rotate-180 text-[#38BDF8]" : ""
        }`}
      />
    </button>
  );
}

interface ChatDrawerProps {
  open: boolean;
  chats: ChatItem[];
  activeUrl: string;
  onSelect: (chat: ChatItem) => void;
  onClose: () => void;
}

export function ChatDrawer({
  open,
  chats,
  activeUrl,
  onSelect,
  onClose,
}: ChatDrawerProps) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      searchRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => c.title.toLowerCase().includes(q));
  }, [chats, query]);

  return (
    <div className="wdsk-drawer shrink-0" data-open={open ? "true" : "false"}>
      <div>
        <div className="border-b border-white/[0.07] bg-white/[0.02] px-3 py-2 flex flex-col gap-1.5">
          {chats.length > 6 && (
            <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] focus-within:border-[#38BDF8]/50 flex items-center gap-2 transition">
              <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Поиск чата..."
                className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
              />
            </div>
          )}

          <div className="max-h-[196px] overflow-y-auto space-y-0.5 pr-0.5">
            {filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-center text-[11px] text-zinc-500">
                {chats.length === 0
                  ? "Чаты пока не загружены"
                  : "Ничего не найдено"}
              </div>
            ) : (
              filtered.map((chat) => {
                const isActive = chat.url === activeUrl;
                return (
                  <button
                    key={chat.id || chat.url}
                    type="button"
                    onClick={() => {
                      onSelect(chat);
                      onClose();
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition cursor-pointer ${
                      isActive
                        ? "text-white font-medium border border-[#2EF2A5]/25"
                        : "text-zinc-300 hover:text-white hover:bg-white/[0.06] border border-transparent"
                    }`}
                    style={
                      isActive
                        ? {
                            background:
                              "linear-gradient(90deg, rgba(46,242,165,0.14) 0%, rgba(56,189,248,0.1) 100%)",
                          }
                        : undefined
                    }
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isActive
                          ? "bg-[#2EF2A5] shadow-[0_0_6px_#2EF2A5]"
                          : "bg-zinc-600"
                      }`}
                    />
                    <span className="truncate flex-1">{chat.title}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
