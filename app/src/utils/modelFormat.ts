import type { BridgeStatus, ModelsState } from "../types/ipc";

function isAutoName(name: string | null | undefined): boolean {
  if (!name) return true;
  const low = name.trim().toLowerCase();
  return low === "" || low === "auto" || low === "авто" || low === "gemini" || low === "default";
}

export function isAutoModelStatus(status: BridgeStatus): boolean {
  if (status.is_auto_model === true) return true;
  return isAutoName(status.active_model_name);
}

/**
 * TopBar ready label:
 * - Free / Auto mode -> "Gemini"
 * - Specific model (e.g. "Neon") -> "Gemini Neon" (without reasoning level)
 */
export function formatTopBarStatusModel(status: BridgeStatus): string {
  if (isAutoModelStatus(status)) return "Gemini";
  const name = (status.active_model_name ?? "").trim();
  if (!name) return "Gemini";
  if (/^gemini\b/i.test(name)) return name;
  return `Gemini ${name}`;
}

/**
 * ChatFeed model message header:
 * - Free / Auto mode -> "Gemini"
 * - Specific model with reasoning -> "Neon (Высокий)"
 * - Specific model without reasoning -> "Neon"
 */
export function formatChatFeedModel(status: BridgeStatus): string {
  if (isAutoModelStatus(status)) return "Gemini";
  const name = (status.active_model_name ?? "").trim();
  if (!name) return "Gemini";
  const reasoning = (status.active_reasoning_level ?? "").trim();
  return reasoning ? `${name} (${reasoning})` : name;
}

/**
 * Compact label for the model selector pill inside PromptInput.
 * Always formats as "Neon (Высокий)" when reasoning level is present.
 */
export function formatModelPickerButton(
  status: BridgeStatus,
  models: ModelsState
): string {
  const name = (status.active_model_name ?? models.active_model_name ?? "").trim();
  const reasoning = (
    status.active_reasoning_level ??
    models.active_reasoning_level ??
    ""
  ).trim();
  if (!name) {
    return models.trigger_label && models.trigger_label.trim()
      ? models.trigger_label.trim()
      : "Auto";
  }
  if (isAutoName(name)) return name;
  return reasoning ? `${name} (${reasoning})` : name;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 Б";
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}
