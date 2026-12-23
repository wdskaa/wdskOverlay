import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import {
  ChevronDown,
  File as FileIcon,
  FileCode,
  FileText,
  Send,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import type { AttachmentItem } from "../types/ipc";
import { formatFileSize } from "../utils/modelFormat";

interface PromptInputProps {
  openNonce: number;
  disabled: boolean;
  isStreaming: boolean;
  hasFeed: boolean;
  attachments: AttachmentItem[];
  modelLabel: string;
  modelMenuOpen: boolean;
  modelDisabled: boolean;
  onToggleModelMenu: () => void;
  onAddAttachment: (att: AttachmentItem) => void;
  onRemoveAttachment: (id: string) => void;
  onSubmit: (text: string) => void;
  onAbort: () => void;
  onEscape: () => void;
}

async function compressClipboardImage(blob: Blob): Promise<AttachmentItem> {
  const bitmap = await createImageBitmap(blob);
  const maxW = 1920;
  const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const mimeType = "image/jpeg";
  const dataUrl = canvas.toDataURL(mimeType, 0.85);
  const rawB64 = dataUrl.split(",")[1] ?? "";
  const approxSize = Math.floor((rawB64.length * 3) / 4);
  return {
    id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: "clipboard.jpg",
    mime_type: mimeType,
    size: approxSize,
    data_base64: rawB64,
    previewUrl: dataUrl,
  };
}

function renderFileIcon(name: string, mime: string) {
  const low = name.toLowerCase();
  if (
    /\.(ts|tsx|js|jsx|rs|py|go|java|kt|c|cpp|h|hpp|cs|json|html|css|sql|yaml|yml|toml|sh|ps1)$/.test(
      low
    ) ||
    mime.includes("json") ||
    mime.includes("javascript") ||
    mime.includes("typescript")
  ) {
    return <FileCode className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />;
  }
  if (
    /\.(pdf|txt|md|doc|docx|csv|log)$/.test(low) ||
    mime.startsWith("text/") ||
    mime === "application/pdf"
  ) {
    return <FileText className="w-3.5 h-3.5 text-[#2EF2A5] shrink-0" />;
  }
  return <FileIcon className="w-3.5 h-3.5 text-indigo-300 shrink-0" />;
}

export function PromptInput({
  openNonce,
  disabled,
  isStreaming,
  hasFeed,
  attachments,
  modelLabel,
  modelMenuOpen,
  modelDisabled,
  onToggleModelMenu,
  onAddAttachment,
  onRemoveAttachment,
  onSubmit,
  onAbort,
  onEscape,
}: PromptInputProps) {
  const [text, setText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [openNonce]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [text]);

  const handleSubmit = () => {
    if (disabled || isStreaming) return;
    if (!text.trim() && attachments.length === 0) return;
    onSubmit(text);
    setText("");
  };

  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        try {
          const compressed = await compressClipboardImage(blob);
          onAddAttachment(compressed);
        } catch {
          // ignore decode error
        }
        return;
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onEscape();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const canSend =
    !disabled && (Boolean(text.trim()) || attachments.length > 0);

  return (
    <div
      className={`px-3 py-2.5 shrink-0 ${
        hasFeed ? "border-t border-white/[0.07]" : ""
      }`}
    >
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-1.5 max-w-[220px] bg-white/[0.05] backdrop-blur-md border border-[#38BDF8]/30 rounded-xl pl-1.5 pr-1.5 py-1"
              title={`${att.name} (${formatFileSize(att.size)})`}
            >
              {att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="w-8 h-6 object-cover rounded-md border border-white/10 shrink-0"
                />
              ) : (
                <div className="w-6 h-6 rounded-md bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0">
                  {renderFileIcon(att.name, att.mime_type)}
                </div>
              )}
              <div className="min-w-0 flex flex-col leading-tight">
                <span className="text-[11px] text-zinc-200 truncate max-w-[120px]">
                  {att.name}
                </span>
                <span className="text-[10px] text-zinc-500">
                  {formatFileSize(att.size)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                className="p-0.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                title="Удалить файл"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-1.5 rounded-xl bg-white/[0.04] backdrop-blur-md border border-white/[0.08] focus-within:border-[#38BDF8]/55 focus-within:bg-white/[0.055] px-3 py-1.5 transition">
        <textarea
          ref={textareaRef}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          onKeyDown={handleKeyDown}
          placeholder="Спросить Gemini"
          className="flex-1 bg-transparent text-zinc-100 placeholder-zinc-500 text-sm leading-6 resize-none outline-none max-h-[108px] py-0.5"
        />

        <button
          type="button"
          onClick={onToggleModelMenu}
          disabled={modelDisabled || isStreaming}
          className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-medium transition shrink-0 max-w-[155px] ${
            modelDisabled || isStreaming
              ? "opacity-40 cursor-default bg-white/[0.03] border-white/[0.06] text-zinc-500"
              : modelMenuOpen
                ? "bg-[#38BDF8]/18 border-[#38BDF8]/45 text-white cursor-pointer"
                : "bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-300 hover:text-white cursor-pointer"
          }`}
          title="Выбрать модель и уровень рассуждений"
        >
          <Sparkles className="w-3 h-3 text-[#2EF2A5] shrink-0" />
          <span className="truncate">{modelLabel}</span>
          <ChevronDown
            className={`w-3 h-3 text-zinc-400 shrink-0 transition-transform ${
              modelMenuOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        {isStreaming ? (
          <button
            type="button"
            onClick={onAbort}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/35 text-xs font-medium transition shrink-0 cursor-pointer"
            title="Остановить генерацию"
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Стоп</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSend}
            className={`p-1.5 rounded-lg transition shrink-0 cursor-pointer ${
              canSend
                ? "aurora-btn-primary text-[#090C12]"
                : "bg-white/[0.05] text-zinc-600 cursor-default"
            }`}
            title="Отправить (Enter)"
          >
            <Send className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
