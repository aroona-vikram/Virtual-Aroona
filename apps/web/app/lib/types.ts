export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: string[];
  error?: boolean;
  needsHandoff?: boolean;
  handoffReason?: string | null;
  handoffState?: "form" | "submitted";
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
export const SESSION_KEY = "va_session_id";
export const MESSAGES_KEY = "va_messages";

export const inputStyle: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  color: "var(--text-primary)",
  caretColor: "var(--accent)",
};

export function fieldClass(extra = "") {
  return `w-full rounded-xl px-3 py-2.5 text-sm outline-none ${extra}`;
}
