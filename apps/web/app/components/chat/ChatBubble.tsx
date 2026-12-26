import ReactMarkdown from "react-markdown";
import { Message } from "../../lib/types";
import HandoffForm from "./HandoffForm";

interface ChatBubbleProps {
  message: Message;
  sessionId: string;
  onHandoffSubmitted: (index: number) => void;
  index: number;
}

export default function ChatBubble({
  message,
  sessionId,
  onHandoffSubmitted,
  index,
}: ChatBubbleProps) {
  const isUser = message.role === "user";

  if (isUser) {
    return (
      <div className="flex items-end justify-end gap-3 mb-6">
        <div
          className="max-w-[70%] px-4 py-3 rounded-2xl rounded-br-sm text-sm leading-relaxed"
          style={{ background: "var(--user-bubble)", color: "#fff" }}
        >
          {message.content}
        </div>
        <div
          className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold"
          style={{ background: "var(--surface-2)", color: "var(--text-secondary)", border: "1px solid var(--border)" }}
        >
          You
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-end gap-3 mb-6">
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-sm font-bold"
        style={{ background: "var(--accent)", color: "#fff" }}
      >
        A
      </div>
      <div className="max-w-[75%] flex flex-col gap-2">
        <div
          className="px-4 py-3 rounded-2xl rounded-bl-sm text-sm leading-relaxed break-words"
          style={{
            background: message.error ? "rgba(239,68,68,0.08)" : "var(--ai-bubble)",
            border: `1px solid ${message.error ? "rgba(239,68,68,0.3)" : "var(--border)"}`,
            color: message.error ? "#fca5a5" : "var(--text-primary)",
          }}
        >
          <ReactMarkdown
            components={{
              h1: ({ children }) => <h1 className="text-base font-semibold mt-1 mb-2">{children}</h1>,
              h2: ({ children }) => <h2 className="text-base font-semibold mt-1 mb-2">{children}</h2>,
              h3: ({ children }) => <h3 className="font-semibold mt-3 mb-1">{children}</h3>,
              p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
              ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
              ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
              strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
            }}
          >
            {message.content}
          </ReactMarkdown>

          {message.needsHandoff && message.handoffState === "form" && (
            <HandoffForm
              sessionId={sessionId}
              triggerReason={message.handoffReason ?? "low_confidence"}
              triggeringQuestion={message.content}
              onSubmitted={() => onHandoffSubmitted(index)}
            />
          )}
          {message.needsHandoff && message.handoffState === "submitted" && (
            <p className="mt-3 text-sm" style={{ color: "#4ade80" }}>
              ✓ Thanks! Aroona will reach out to you soon.
            </p>
          )}
        </div>

        {message.sources && message.sources.length > 0 && (
          <div className="text-xs px-1" style={{ color: "var(--text-secondary)" }}>
            Based on knowledge from {message.sources.length} source{message.sources.length > 1 ? "s" : ""}
          </div>
        )}
      </div>
    </div>
  );
}
