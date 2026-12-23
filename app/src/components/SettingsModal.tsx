import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Save, X } from "lucide-react";
import type { AppConfig } from "../types/ipc";

const IDLE_UNLOAD_OPTIONS = [
  { value: 0, label: "Выкл" },
  { value: 30, label: "30 сек" },
  { value: 120, label: "2 мин" },
  { value: 300, label: "5 мин" },
] as const;

interface SettingsModalProps {
  onClose: () => void;
}

export function SettingsModal({ onClose }: SettingsModalProps) {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [autostart, setAutostart] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    Promise.all([
      invoke<AppConfig>("get_config"),
      invoke<boolean>("get_autostart"),
    ])
      .then(([loadedCfg, auto]) => {
        setCfg(loadedCfg);
        setAutostart(auto);
      })
      .catch((e) => setError(String(e)));
  }, []);

  if (!cfg) {
    return (
      <div className="p-4 text-xs text-zinc-400">Загрузка настроек...</div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const updated = await invoke<AppConfig>("update_config", { config: cfg });
      const nextAuto = await invoke<boolean>("set_autostart", {
        enabled: autostart,
      });
      setCfg(updated);
      setAutostart(nextAuto);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 flex flex-col gap-3.5 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-100">
          Настройки wdskOverlay
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {error && (
        <div className="text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
          {error}
        </div>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-zinc-400">
          Глобальный хоткей вызова оверлея (применяется на лету)
        </span>
        <input
          value={cfg.hotkey_text}
          onChange={(e) => setCfg({ ...cfg, hotkey_text: e.target.value })}
          className="bg-white/[0.04] border border-white/[0.1] rounded-lg px-3 py-2 text-zinc-100 outline-none focus:border-[#38BDF8] font-mono"
          placeholder="Alt+Q"
        />
        <span className="text-[11px] text-zinc-500">
          Примеры: Alt+Q, Ctrl+Space, F9, Alt+Shift+G. Скриншоты вставляются через Win+Shift+S → Ctrl+V.
        </span>
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-zinc-400">
          Выгрузка из памяти в простое (экономия ОЗУ)
        </span>
        <div className="grid grid-cols-4 gap-1.5">
          {IDLE_UNLOAD_OPTIONS.map((opt) => {
            const active = cfg.idle_unload_secs === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setCfg({ ...cfg, idle_unload_secs: opt.value })
                }
                className={`py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                  active
                    ? "bg-[#38BDF8]/18 border-[#38BDF8]/60 text-white"
                    : "bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.07]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex items-center gap-2.5 pt-0.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={autostart}
          onChange={(e) => setAutostart(e.target.checked)}
          className="w-4 h-4 rounded accent-indigo-500 cursor-pointer"
        />
        <span className="text-zinc-200">
          Автозапуск с Windows (тихий старт в системный трей)
        </span>
      </label>

      <div className="flex items-center justify-between pt-1">
        <span className="text-emerald-400">
          {savedNotice ? "Сохранено и применено" : ""}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 cursor-pointer"
          >
            Назад
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg aurora-btn-primary text-[#090C12] font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Сохранить</span>
          </button>
        </div>
      </div>
    </div>
  );
}
