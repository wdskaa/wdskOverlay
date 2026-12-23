import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AlertCircle, Sparkles } from "lucide-react";
import type { HudToastPayload } from "../types/ipc";

type Phase = "hidden" | "enter" | "exit";

export function HudApp() {
  const [{ payload, phase }, setState] = useState<{
    payload: HudToastPayload | null;
    phase: Phase;
  }>({ payload: null, phase: "hidden" });

  useEffect(() => {
    let disposed = false;
    const cleanups: Array<() => void> = [];

    const onShow = (next: HudToastPayload) => {
      if (disposed) return;
      setState((cur) => {
        if (cur.payload && cur.payload.id > next.id) return cur;
        return { payload: next, phase: "enter" };
      });
    };

    const onHide = ({ id }: { id: number }) => {
      if (disposed) return;
      setState((cur) => {
        if (cur.payload && cur.payload.id === id) {
          return { ...cur, phase: "exit" };
        }
        return cur;
      });
    };

    const init = async () => {
      const [unShow, unHide] = await Promise.all([
        listen<HudToastPayload>("hud:show", (ev) => onShow(ev.payload)),
        listen<{ id: number }>("hud:hide", (ev) => onHide(ev.payload)),
      ]);
      if (disposed) {
        unShow();
        unHide();
        return;
      }
      cleanups.push(unShow, unHide);

      const initial = await invoke<HudToastPayload | null>("hud_ready").catch(
        () => null
      );
      if (!disposed && initial) {
        onShow(initial);
      }
    };

    void init();

    return () => {
      disposed = true;
      cleanups.forEach((fn) => fn());
    };
  }, []);

  if (!payload || phase === "hidden") {
    return null;
  }

  const isError = payload.kind === "error";
  const animClass = phase === "enter" ? "wdsk-hud-enter" : "wdsk-hud-exit";

  return (
    <div className="w-screen h-screen p-[14px] flex items-center justify-center pointer-events-none select-none overflow-hidden bg-transparent box-border">
      <div
        key={payload.id}
        className={`w-full h-full p-[1px] rounded-[17px] ${animClass}`}
        style={{
          background: isError
            ? "linear-gradient(135deg, rgba(244,63,94,0.6), rgba(139,92,246,0.45))"
            : "linear-gradient(135deg, rgba(46,242,165,0.52), rgba(56,189,248,0.42), rgba(139,92,246,0.52))",
          boxShadow: isError
            ? "0 8px 20px -4px rgba(0,0,0,0.78), 0 0 16px -4px rgba(244,63,94,0.45)"
            : "0 8px 22px -4px rgba(0,0,0,0.78), -4px -2px 14px -4px rgba(46,242,165,0.32), 4px 4px 16px -4px rgba(139,92,246,0.35)",
        }}
      >
        <div className="relative w-full h-full rounded-[16px] aurora-surface overflow-hidden flex items-center gap-3 pl-4 pr-3.5">
          {/* Left glowing accent bar */}
          <div
            className="absolute left-0 top-2 bottom-2 w-[3.5px] rounded-r-full"
            style={{
              background: isError
                ? "#f43f5e"
                : "linear-gradient(180deg, #2EF2A5 0%, #38BDF8 52%, #8B5CF6 100%)",
              boxShadow: isError
                ? "0 0 10px rgba(244,63,94,0.8)"
                : "0 0 12px rgba(46,242,165,0.8)",
            }}
          />

          {/* Icon medallion */}
          <div
            className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center border ${
              isError
                ? "bg-rose-500/15 border-rose-500/35 text-rose-400"
                : "bg-white/[0.05] border-[#38BDF8]/35 text-[#2EF2A5]"
            }`}
          >
            {isError ? (
              <AlertCircle className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </div>

          {/* Text */}
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isError
                    ? "bg-rose-400"
                    : "bg-[#2EF2A5] shadow-[0_0_6px_#2EF2A5]"
                }`}
              />
              <span className="text-[11px] font-semibold tracking-wide text-zinc-300 truncate">
                {payload.title}
              </span>
            </div>
            <div className="mt-0.5 text-[12.5px] text-zinc-100 truncate">
              {payload.preview}
            </div>
          </div>

          {/* Bottom gradient countdown bar */}
          <div className="absolute left-0 right-0 bottom-0 h-[2px] bg-white/[0.06]">
            <div
              key={`bar-${payload.id}`}
              className="h-full w-full wdsk-hud-countdown"
              style={{
                background: isError
                  ? "#f43f5e"
                  : "linear-gradient(90deg, #2EF2A5 0%, #38BDF8 55%, #8B5CF6 100%)",
                animationDuration: `${payload.durationMs}ms`,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
