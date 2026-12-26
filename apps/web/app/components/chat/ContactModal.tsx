"use client";

import { useState, FormEvent } from "react";
import { API_URL, inputStyle, fieldClass } from "../../lib/types";

interface ContactModalProps {
  sessionId: string;
  onClose: () => void;
}

export default function ContactModal({ sessionId, onClose }: ContactModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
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
          triggerReason: "proactive",
          triggeringQuestion: "(proactive contact)",
          name: name.trim(),
          email: email.trim(),
          message: message.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setError("Couldn't send your message. Please try again or email aroona.vikram@gmail.com directly.");
        return;
      }
      setSubmitted(true);
    } catch {
      setError("Couldn't reach the server.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 flex items-center justify-center z-50 px-4"
      style={{ background: "rgba(0,0,0,0.65)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="w-full max-w-md rounded-2xl p-6"
        style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
            Contact Aroona directly
          </h2>
          <button
            onClick={onClose}
            aria-label="Close contact form"
            className="text-lg cursor-pointer"
            style={{ color: "var(--text-secondary)", background: "none", border: "none" }}
          >
            ✕
          </button>
        </div>

        {submitted ? (
          <div className="text-center py-6">
            <div className="text-3xl mb-3">✉️</div>
            <p className="text-sm font-medium mb-1" style={{ color: "var(--text-primary)" }}>
              Message received!
            </p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Aroona will get back to you soon.
            </p>
            <button
              onClick={onClose}
              className="mt-5 px-4 py-2 rounded-xl text-sm cursor-pointer"
              style={{ background: "var(--surface-2)", color: "var(--text-secondary)", border: "1px solid var(--border)" }}
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <p className="text-xs mb-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Leave your details and Aroona will reach out to you directly.
            </p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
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
              <div>
                <label className="block text-xs mb-1" style={{ color: "var(--text-secondary)" }}>
                  Message (optional)
                </label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={3}
                  placeholder="What would you like to discuss?"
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
                className="py-2.5 rounded-xl text-sm font-medium cursor-pointer disabled:opacity-50"
                style={{ background: "var(--accent)", color: "#fff" }}
              >
                {submitting ? "Sending…" : "Send"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
