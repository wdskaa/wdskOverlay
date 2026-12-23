import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, Sparkles } from "lucide-react";
import type { ChatMessage } from "../types/ipc";

interface ChatFeedProps {
  history: ChatMessage[];
  modelLabel: string;
  isLoadingChat?: boolean;
  streamingMarkdown: string;
  isStreaming: boolean;
  thinkingStatus: string | null;
  stageLabel: string | null;
  errorText: string | null;
  contentRef: RefObject<HTMLDivElement>;
}

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractText(props?.children);
  }
  return "";
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const raw = extractText(children).replace(/\n$/, "");
    try {
      await invoke("copy_to_clipboard", { text: raw });
    } catch {
      await navigator.clipboard?.writeText(raw).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="relative group my-2 rounded-xl overflow-hidden border border-white/[0.08] bg-white/[0.03] backdrop-blur-md">
      <button
        type="button"
        onClick={handleCopy}
        className="absolute top-2 right-2 flex items-center gap-1 px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-[11px] text-zinc-200 opacity-80 group-hover:opacity-100 transition cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="w-3 h-3 text-[#2EF2A5]" />
            <span>OK</span>
          </>
        ) : (
          <>
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </>
        )}
      </button>
      <pre className="p-3 pr-16 overflow-x-auto text-xs leading-relaxed m-0">
        {children}
      </pre>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await invoke("copy_to_clipboard", { text });
    } catch {
      await navigator.clipboard?.writeText(text).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      className="opacity-0 group-hover:opacity-100 focus:opacity-100 flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition cursor-pointer shrink-0"
      title="Копировать ответ"
    >
      {copied ? (
        <Check className="w-3 h-3 text-[#2EF2A5]" />
      ) : (
        <Copy className="w-3 h-3" />
      )}
      <span>{copied ? "Скопировано" : "Копировать"}</span>
    </button>
  );
}

export function ChatFeed({
  history,
  modelLabel,
  isLoadingChat = false,
  streamingMarkdown,
  isStreaming,
  thinkingStatus,
  stageLabel,
  errorText,
  contentRef,
}: ChatFeedProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const autoScrollRef = useRef(true);

  const hasContent =
    history.length > 0 ||
    isLoadingChat ||
    Boolean(streamingMarkdown) ||
    isStreaming ||
    Boolean(errorText);

  useEffect(() => {
    if (!scrollRef.current || !autoScrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [history, streamingMarkdown, thinkingStatus, stageLabel, errorText, isStreaming]);

  if (!hasContent) return null;

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    autoScrollRef.current = distanceFromBottom < 48;
  };

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 min-h-0 overflow-y-auto px-4 py-3"
    >
      <div ref={contentRef} className="space-y-3.5 pb-1">
        {isLoadingChat && history.length === 0 && !isStreaming && (
          <div className="flex items-center gap-2 text-xs py-1">
            <span
              className="w-2.5 h-2.5 rounded-full aurora-pulse shrink-0"
              style={{
                background:
                  "linear-gradient(135deg, #2EF2A5 0%, #38BDF8 55%, #8B5CF6 100%)",
                boxShadow: "0 0 10px rgba(56, 189, 248, 0.7)",
              }}
            />
            <span className="text-zinc-400">Загрузка чата...</span>
          </div>
        )}

        {history.map((msg, idx) =>
          msg.role === "user" ? (
            <div key={`u-${idx}`} className="flex justify-end">
              <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-white/[0.05] backdrop-blur-md border border-white/[0.09] px-3.5 py-2 text-[13.5px] leading-relaxed text-zinc-100 whitespace-pre-wrap break-words select-text">
                {msg.markdown}
              </div>
            </div>
          ) : (
            <div
              key={`m-${idx}`}
              className="group relative flex flex-col gap-1 pr-1"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
                  <Sparkles className="w-3 h-3 text-[#2EF2A5]" />
                  <span>{modelLabel}</span>
                </div>
                <CopyButton text={msg.markdown} />
              </div>
              <div className="md-body">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  rehypePlugins={[rehypeHighlight]}
                  components={{
                    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
                  }}
                >
                  {msg.markdown}
                </ReactMarkdown>
              </div>
            </div>
          )
        )}

        {(isStreaming || streamingMarkdown) && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500">
              <Sparkles className="w-3 h-3 text-[#38BDF8]" />
              <span>{modelLabel}</span>
            </div>

            {streamingMarkdown ? (
              <div className="md-body">
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  rehypePlugins={[rehypeHighlight]}
                  components={{
                    pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
                  }}
                >
                  {streamingMarkdown}
                </ReactMarkdown>
              </div>
            ) : null}

            {isStreaming && (
              <div className="flex items-center gap-2 text-xs pt-0.5">
                <span
                  className="w-2.5 h-2.5 rounded-full aurora-pulse shrink-0"
                  style={{
                    background:
                      "linear-gradient(135deg, #2EF2A5 0%, #38BDF8 55%, #8B5CF6 100%)",
                    boxShadow: "0 0 10px rgba(56, 189, 248, 0.7)",
                  }}
                />
                <span className="bg-gradient-to-r from-[#2EF2A5] via-[#38BDF8] to-[#8B5CF6] bg-clip-text text-transparent font-medium">
                  {stageLabel || "Думает..."}
                </span>
                {!stageLabel && thinkingStatus && (
                  <span className="text-zinc-500 truncate max-w-[440px]">
                    · {thinkingStatus}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {errorText && (
          <div className="text-xs text-rose-300 bg-rose-500/12 border border-rose-500/25 rounded-xl px-3 py-2">
            {errorText}
          </div>
        )}
      </div>
    </div>
  );
}
