"use client";

import { useEffect, useRef, useState } from "react";
import { Message, API_URL, SESSION_KEY, MESSAGES_KEY } from "../lib/types";
import ChatBubble from "../components/chat/ChatBubble";
import TypingIndicator from "../components/chat/TypingIndicator";
import ContactModal from "../components/chat/ContactModal";

export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(SESSION_KEY);
    if (stored) sessionIdRef.current = stored;

    const storedMessages = localStorage.getItem(MESSAGES_KEY);
    if (storedMessages) {
      try {
        const parsed = JSON.parse(storedMessages);
        // Stored messages may predate client-side ids; re-key them on load so
        // React reconciliation never has to fall back to array indices.
        if (Array.isArray(parsed)) {
          setMessages(parsed.map((m: Omit<Message, "id">) => ({ ...m, id: crypto.randomUUID() })));
        }
      } catch (err) {
        console.warn("Failed to parse stored messages:", err);
      }
    }
  }, []);

  useEffect(() => {
    if (messages.length > 0) {
      localStorage.setItem(MESSAGES_KEY, JSON.stringify(messages));
    }
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  function handleHandoffSubmitted(index: number) {
    setMessages((prev) =>
      prev.map((m, i) => (i === index ? { ...m, handoffState: "submitted" as const } : m))
    );
  }

  function clearSession() {
    setMessages([]);
    sessionIdRef.current = null;
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(MESSAGES_KEY);
    inputRef.current?.focus();
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isLoading) return;
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "user", content: trimmed }]);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setIsLoading(true);
    try {
      const res = await fetch(`${API_URL}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          ...(sessionIdRef.current ? { sessionId: sessionIdRef.current } : {}),
        }),
      });
      if (!res.ok) {
        let msg = "Something went wrong. Please try again.";
        try {
          const d = await res.json() as { message?: string };
          if (d.message) msg = d.message;
        } catch { /**/ }
        setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "assistant", content: msg, error: true }]);
        return;
      }
      const data = await res.json() as {
        answer: string;
        sources: string[];
        sessionId: string;
        needsHandoff: boolean;
        handoffReason: string | null;
      };
      if (data.sessionId) {
        sessionIdRef.current = data.sessionId;
        localStorage.setItem(SESSION_KEY, data.sessionId);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data.answer,
          sources: data.sources,
          needsHandoff: data.needsHandoff,
          handoffReason: data.handoffReason,
          handoffState: data.needsHandoff ? "form" : undefined,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "assistant", content: "Couldn't reach the backend. Make sure it's running on port 3000.", error: true },
      ]);
    } finally {
      setIsLoading(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const currentSessionId = sessionIdRef.current ?? crypto.randomUUID();

  return (
    <div className="flex flex-col h-screen" style={{ background: "var(--background)" }}>
      {/* Header */}
      <header
        className="flex-shrink-0 px-6 py-4 flex items-center gap-3"
        style={{ borderBottom: "1px solid var(--border)", background: "var(--surface)" }}
      >
        <a
          href="/"
          className="text-sm cursor-pointer mr-1"
          style={{ color: "var(--text-secondary)", background: "none", border: "none", textDecoration: "none" }}
          title="Back to home"
        >
          ←
        </a>
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold flex-shrink-0"
          style={{ background: "var(--accent)", color: "#fff" }}
        >
          A
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold truncate" style={{ color: "var(--text-primary)" }}>
            Talk to Virtual Aroona
          </h1>
          <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
            AI Automation &amp; Conversational AI Engineer
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3 flex-shrink-0">
          <button
            onClick={clearSession}
            className="text-xs px-3 py-1.5 rounded-full cursor-pointer flex items-center gap-1.5"
            title="Start new conversation"
            style={{ color: "var(--text-secondary)", background: "var(--surface-2)", border: "1px solid var(--border)" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
              <path d="M3 21v-5h5" />
            </svg>
            <span className="hidden sm:inline">New Chat</span>
          </button>
          <button
            onClick={() => setShowContactModal(true)}
            className="text-xs px-3 py-1.5 rounded-full cursor-pointer hidden sm:block"
            style={{ color: "var(--text-secondary)", background: "var(--surface-2)", border: "1px solid var(--border)" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
          >
            Contact Aroona directly
          </button>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ background: "#22c55e" }} />
            <span className="text-xs hidden sm:block" style={{ color: "var(--text-secondary)" }}>Online</span>
          </div>
        </div>
      </header>

      {/* Messages */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-2xl mx-auto">
          {messages.length === 0 && (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-center gap-4 select-none">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold"
                style={{ background: "var(--accent)", color: "#fff" }}
              >
                A
              </div>
              <div>
                <h2 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                  Virtual Aroona
                </h2>
                <p className="text-sm max-w-sm" style={{ color: "var(--text-secondary)" }}>
                  Ask me about my experience, projects, or what I&apos;m looking for next.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 mt-2">
                {[
                  "What AI projects have you built?",
                  "What stack do you work with?",
                  "Why RAG instead of fine-tuning?",
                  "What roles are you targeting?",
                ].map((s) => (
                  <button
                    key={s}
                    onClick={() => { setInput(s); inputRef.current?.focus(); }}
                    className="text-xs px-3 py-1.5 rounded-full cursor-pointer"
                    style={{ background: "var(--surface-2)", color: "var(--text-secondary)", border: "1px solid var(--border)" }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)"; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)"; }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((msg, i) => (
            <ChatBubble
              key={msg.id}
              index={i}
              message={msg}
              sessionId={currentSessionId}
              onHandoffSubmitted={handleHandoffSubmitted}
            />
          ))}
          {isLoading && <TypingIndicator />}
          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Input */}
      <footer
        className="flex-shrink-0 px-4 sm:px-8 py-4"
        style={{ borderTop: "1px solid var(--border)", background: "var(--surface)" }}
      >
        <form onSubmit={handleSubmit} className="max-w-2xl mx-auto flex items-end gap-3">
          <div
            className="flex-1 flex items-end rounded-2xl px-4 py-3"
            style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            onFocusCapture={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = "var(--accent)"; }}
            onBlurCapture={(e) => { (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)"; }}
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder="Ask me anything…"
              disabled={isLoading}
              rows={1}
              aria-label="Chat input"
              className="flex-1 bg-transparent resize-none outline-none text-sm leading-relaxed disabled:opacity-50"
              style={{ color: "var(--text-primary)", caretColor: "var(--accent)", maxHeight: "160px" }}
            />
          </div>
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send message"
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            style={{ background: "var(--accent)", color: "#fff" }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </button>
        </form>
        <p className="text-center text-xs mt-3 max-w-2xl mx-auto" style={{ color: "var(--text-secondary)" }}>
          Answers are grounded in Aroona&apos;s actual knowledge base — not generated from scratch.
          <br />
          To prevent abuse, this demo applies basic rate limiting based on connection metadata (e.g. IP address,
          hashed and used only for short-term abuse prevention). No personal data is stored beyond this purpose.
        </p>
      </footer>

      {showContactModal && (
        <ContactModal sessionId={currentSessionId} onClose={() => setShowContactModal(false)} />
      )}
    </div>
  );
}
