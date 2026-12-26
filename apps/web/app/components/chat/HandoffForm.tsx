"use client";

import { useState, FormEvent } from "react";
import { API_URL, inputStyle, fieldClass } from "../../lib/types";

interface HandoffFormProps {
  sessionId: string;
  triggerReason: string;
  triggeringQuestion: string;
  onSubmitted: () => void;
}

export default function HandoffForm({
  sessionId,
  triggerReason,
  triggeringQuestion,
  onSubmitted,
}: HandoffFormProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/handoff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          triggerReason,
          triggeringQuestion,
          name: name.trim(),
          email: email.trim(),
          message: message.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setError("Couldn't send your message. Please try again or email aroona.vikram@gmail.com directly.");
        return;
      }
      onSubmitted();
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3 mt-3">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
            Name *
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Your name"
            className={fieldClass()}
            style={inputStyle}
            onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; }}
            onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
          />
        </div>
        <div>
          <label className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
            Email *
          </label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="you@company.com"
            className={fieldClass()}
            style={inputStyle}
            onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; }}
            onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
          />
        </div>
      </div>
      <div>
        <label className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
          Message (optional)
        </label>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={2}
          placeholder="Anything you'd like Aroona to know…"
          className={fieldClass("resize-none")}
          style={inputStyle}
          onFocus={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; }}
          onBlur={(e) => { e.currentTarget.style.borderColor = "var(--border)"; }}
        />
      </div>
      {error && <p className="text-xs" style={{ color: "#f87171" }}>{error}</p>}
      <button
        type="submit"
        disabled={submitting || !name.trim() || !email.trim()}
        className="self-start px-4 py-2 rounded-xl text-sm font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        style={{ background: "var(--accent)", color: "#fff" }}
      >
        {submitting ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
