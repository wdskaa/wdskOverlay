import { Check, Cpu, RefreshCw, Sparkles } from "lucide-react";
import type { ModelsState } from "../types/ipc";

interface ModelPickerDrawerProps {
  open: boolean;
  loading: boolean;
  modelsState: ModelsState;
  onRefresh: () => void;
  onSelect: (modelId: string, reasoningLevel?: string | null) => void;
  onClose: () => void;
}

export function ModelPickerDrawer({
  open,
  loading,
  modelsState,
  onRefresh,
  onSelect,
  onClose,
}: ModelPickerDrawerProps) {
  if (!open) return null;

  const activeModel =
    modelsState.models.find((m) => m.selected) ??
    modelsState.models.find(
      (m) =>
        modelsState.active_model_id && m.id === modelsState.active_model_id
    ) ??
    null;

  const reasoningLevels = activeModel?.reasoning_levels ?? [];

  return (
    <div className="border-t border-white/[0.07] bg-white/[0.025] backdrop-blur-md px-3 py-2.5 shrink-0">
      <div className="flex items-center justify-between gap-2 pb-1.5 px-1">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
          <Cpu className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span>Модель Gemini</span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.07] disabled:opacity-40 transition cursor-pointer"
          title="Обновить список моделей из Gemini"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          <span>Обновить</span>
        </button>
      </div>

      {modelsState.models.length === 0 ? (
        <div className="px-2 py-2.5 text-xs text-zinc-400 flex items-center justify-between gap-2">
          <span>
            {loading
              ? "Загрузка доступных моделей..."
              : "Список моделей пока не получен"}
          </span>
          {!loading && (
            <button
              type="button"
              onClick={onRefresh}
              className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[11px] transition cursor-pointer"
            >
              Загрузить
            </button>
          )}
        </div>
      ) : (
        <div className="max-h-[196px] overflow-y-auto space-y-1 pr-0.5">
          {modelsState.models.map((model) => {
            const isSelected =
              model.selected ||
              (Boolean(modelsState.active_model_id) &&
                model.id === modelsState.active_model_id);
            return (
              <button
                key={model.id}
                type="button"
                disabled={model.disabled}
                onClick={() => {
                  onSelect(model.id, null);
                  if (model.reasoning_levels.length === 0) {
                    onClose();
                  }
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left border transition ${
                  model.disabled
                    ? "opacity-45 cursor-not-allowed border-transparent bg-transparent"
                    : isSelected
                      ? "bg-[#38BDF8]/12 border-[#38BDF8]/35 text-white cursor-pointer"
                      : "bg-white/[0.02] hover:bg-white/[0.06] border-white/[0.05] text-zinc-200 cursor-pointer"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium truncate">
                    <Sparkles
                      className={`w-3 h-3 shrink-0 ${
                        isSelected ? "text-[#2EF2A5]" : "text-zinc-500"
                      }`}
                    />
                    <span className="truncate">{model.name}</span>
                  </div>
                  {model.description && (
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5 pl-[18px]">
                      {model.description}
                    </div>
                  )}
                </div>
                {isSelected && (
                  <Check className="w-3.5 h-3.5 text-[#2EF2A5] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {reasoningLevels.length > 0 && activeModel && (
        <div className="mt-2 pt-2 border-t border-white/[0.07] flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] text-zinc-400 shrink-0">
            Рассуждения
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {reasoningLevels.map((lvl) => {
              const active =
                lvl.selected ||
                (Boolean(modelsState.active_reasoning_level) &&
                  lvl.label.toLowerCase() ===
                    modelsState.active_reasoning_level?.toLowerCase());
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => {
                    onSelect(activeModel.id, lvl.label);
                    onClose();
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                    active
                      ? "bg-[#2EF2A5]/18 border-[#2EF2A5]/45 text-[#2EF2A5]"
                      : "bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.09] hover:text-white"
                  }`}
                >
                  {lvl.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
