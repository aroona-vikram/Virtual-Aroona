"use client";

import { useRouter } from "next/navigation";

export default function LandingPage() {
  const router = useRouter();

  return (
    <div
      className="flex flex-col items-center justify-center min-h-screen gap-6 px-4 py-8"
      style={{ background: "var(--background)" }}
    >
      {/* Identity */}
      <div className="text-center">
        <div
          className="w-14 h-14 rounded-xl flex items-center justify-center text-2xl font-bold mx-auto mb-3"
          style={{ background: "var(--accent)", color: "#fff" }}
        >
          A
        </div>
        <h1 className="text-xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
          Virtual Aroona
        </h1>
        <p className="text-xs max-w-xs mx-auto leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          AI Automation &amp; Conversational AI Engineer
        </p>
      </div>

      {/* Mode selector */}
      <div className="flex gap-4 flex-wrap justify-center">
        {/* Chat */}
        <button
          onClick={() => router.push("/chat")}
          className="group flex flex-col items-center gap-3 p-6 rounded-2xl cursor-pointer w-40"
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            transition: "border-color 0.15s",
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)"; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; }}
        >
          <span className="text-3xl">💬</span>
          <div className="text-center">
            <div className="text-sm font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
              Chat
            </div>
            <div className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Ask me anything in text
            </div>
          </div>
        </button>

        {/* Voice */}
        <button
          onClick={() => router.push("/voice")}
          className="group flex flex-col items-center gap-3 p-6 rounded-2xl cursor-pointer w-40"
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            transition: "border-color 0.15s",
          }}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)"; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)"; }}
        >
          <span className="text-3xl">🎙️</span>
          <div className="text-center">
            <div className="text-sm font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
              Voice
            </div>
            <div className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Talk to me directly
            </div>
          </div>
        </button>
      </div>

      {/* Demo link */}
      <button
        onClick={() => router.push("/demo")}
        className="flex items-center gap-2 text-sm px-4 py-1.5 rounded-full"
        style={{
          background: "none",
          border: "1px solid var(--border)",
          color: "var(--text-secondary)",
          cursor: "pointer",
          transition: "border-color 0.15s, color 0.15s",
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--accent)";
          (e.currentTarget as HTMLButtonElement).style.color = "var(--accent)";
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)";
          (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)";
        }}
      >
        ▶ Watch demo
      </button>

      <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
        Answers grounded in Aroona&apos;s actual knowledge base
      </p>
    </div>
  );
}
