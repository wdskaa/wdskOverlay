import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AppWindow,
  ExternalLink,
  Keyboard,
  LogOut,
  MessageSquare,
  Power,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import type { BridgeStatus } from "../types/ipc";

const DEFAULT_STATUS: BridgeStatus = {
  gemini_ready: false,
  needs_login: false,
  busy: false,
  sleeping: false,
  waking: false,
  active_chat_title: null,
  url: null,
  active_request_id: null,
};

export function TrayPopupApp() {
  const [status, setStatus] = useState<BridgeStatus>(DEFAULT_STATUS);
  const [hotkey, setHotkey] = useState("Alt+Q");
  const [autostart, setAutostart] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reloading, setReloading] = useState(false);

  const cardRef = useRef<HTMLDivElement | null>(null);

  const syncAll = useCallback(async () => {
    try {
      const [snap, auto] = await Promise.all([
        invoke<{ status: BridgeStatus; hotkey_text: string }>("get_bridge_state"),
        invoke<boolean>("get_autostart"),
      ]);
      setStatus(snap.status);
      setHotkey(snap.hotkey_text || "Alt+Q");
      setAutostart(auto);
    } catch {
      // ignore transient startup error
    }
  }, []);

  useEffect(() => {
    void syncAll();
    const cleanups: Array<() => void> = [];

    const setup = async () => {
      const u1 = await listen("tray:opened", () => {
        void syncAll();
      });
      const u2 = await listen<BridgeStatus>("bridge:status", (ev) => {
        setStatus(ev.payload);
      });
      cleanups.push(u1, u2);
    };
    void setup();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        void invoke("tray_hide");
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      cleanups.forEach((fn) => fn());
    };
  }, [syncAll]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height) + 28; // +14px top & bottom glow padding
      if (h > 100) {
        void invoke("tray_resize", { height: h }).catch(() => {});
      }
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    return () => ro.disconnect();
  }, [status, autostart, hotkey]);

  const badge = status.sleeping
    ? {
        label: "СПИТ",
        cls: "text-indigo-300 bg-indigo-400/15 border-indigo-400/35",
        dot: "bg-indigo-400",
      }
    : status.waking
      ? {
          label: "ПРОСЫПАЕТСЯ",
          cls: "text-amber-200 bg-amber-400/15 border-amber-400/35",
          dot: "bg-amber-300 animate-pulse",
        }
      : status.needs_login
        ? {
            label: "НУЖЕН ВХОД",
            cls: "text-amber-300 bg-amber-400/15 border-amber-400/35",
            dot: "bg-amber-400",
          }
        : status.busy
          ? {
              label: "ДУМАЕТ",
              cls: "text-[#38BDF8] bg-[#38BDF8]/15 border-[#38BDF8]/35",
              dot: "bg-[#38BDF8]",
            }
          : status.gemini_ready
            ? {
                label: "ГОТОВ",
                cls: "text-[#2EF2A5] bg-[#2EF2A5]/15 border-[#2EF2A5]/35",
                dot: "bg-[#2EF2A5]",
              }
            : {
                label: "ЗАГРУЗКА",
                cls: "text-zinc-300 bg-white/[0.07] border-white/15",
                dot: "bg-zinc-400",
              };

  const handleToggleAutostart = async () => {
    const next = !autostart;
    setAutostart(next);
    try {
      const res = await invoke<boolean>("set_autostart", { enabled: next });
      setAutostart(res);
    } catch {
      setAutostart(!next);
    }
  };

  const handleRefreshChats = async () => {
    setRefreshing(true);
    await invoke("refresh_chats").catch(() => {});
    setTimeout(() => setRefreshing(false), 650);
  };

  const handleReload = async () => {
    setReloading(true);
    await invoke("reload_gemini_host").catch(() => {});
    setTimeout(() => setReloading(false), 900);
  };

  return (
    <div className="w-screen h-screen p-[14px] bg-transparent overflow-hidden select-none box-border flex items-end justify-center">
      <div
        ref={cardRef}
        className="w-full p-[1px] rounded-[18px] aurora-shell box-border"
      >
        <div className="w-full rounded-[17px] aurora-surface p-3.5 flex flex-col gap-3 overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl p-1 shrink-0 flex items-center justify-center bg-white/[0.05] border border-white/[0.12]"
                style={{
                  boxShadow:
                    "0 0 14px -3px rgba(46,242,165,0.45), 0 0 12px -4px rgba(139,92,246,0.4)",
                }}
              >
                <img
                  src="/ico.png"
                  alt="wdskOverlay"
                  className="w-full h-full object-contain rounded-lg"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-white tracking-tight leading-tight">
                  wdskOverlay
                </div>
                <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                  Gemini Game Overlay
                </div>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wider border shrink-0 ${badge.cls}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
              {badge.label}
            </span>
          </div>

          {/* Info pill: active chat + hotkey */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08]">
            <div className="flex items-center gap-1.5 min-w-0 text-xs text-zinc-300">
              <MessageSquare className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span className="truncate">
                {status.active_chat_title || "Новый чат Gemini"}
              </span>
            </div>
            <span className="px-1.5 py-0.5 rounded-md bg-white/[0.07] border border-white/[0.1] text-[10.5px] font-mono text-zinc-200 shrink-0">
              {hotkey}
            </span>
          </div>

          {/* Primary CTA */}
          <button
            type="button"
            onClick={() => void invoke("tray_open_overlay")}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl aurora-btn-primary text-[#090C12] font-semibold text-xs tracking-wide transition cursor-pointer"
          >
            <AppWindow className="w-4 h-4" />
            <span>Открыть оверлей</span>
          </button>

          {/* Menu rows */}
          <div className="flex flex-col gap-1 text-xs">
            <button
              type="button"
              onClick={() => void invoke("open_gemini_window")}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-zinc-200 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <ExternalLink className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Окно Gemini (Вход / Отладка)</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleAutostart()}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-zinc-200 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Power className="w-3.5 h-3.5 text-[#2EF2A5]" />
                <span>Автозапуск с Windows</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide border transition ${
                  autostart
                    ? "bg-[#2EF2A5]/20 text-[#2EF2A5] border-[#2EF2A5]/40"
                    : "bg-white/[0.06] text-zinc-400 border-white/[0.1]"
                }`}
              >
                {autostart ? "ВКЛ" : "ВЫКЛ"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void invoke("tray_open_settings")}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-zinc-200 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Keyboard className="w-3.5 h-3.5 text-[#8B5CF6]" />
                <span>Настройки хоткея</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleRefreshChats()}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-zinc-200 transition cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[#38BDF8] ${
                    refreshing ? "animate-spin" : ""
                  }`}
                />
                <span>Обновить список чатов</span>
              </span>
            </button>
          </div>

          {/* Footer dual actions */}
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.07]">
            <button
              type="button"
              onClick={() => void handleReload()}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-300 hover:text-white transition cursor-pointer"
            >
              <RotateCcw
                className={`w-3.5 h-3.5 text-[#38BDF8] ${
                  reloading ? "animate-spin" : ""
                }`}
              />
              <span>Перезагрузить</span>
            </button>

            <button
              type="button"
              onClick={() => void invoke("quit_app")}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/24 border border-rose-500/25 text-xs text-rose-300 hover:text-rose-200 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Выход</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
