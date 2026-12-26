export default function TypingIndicator() {
  return (
    <div className="flex items-end gap-3 mb-6">
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-sm font-bold"
        style={{ background: "var(--accent)", color: "#fff" }}
      >
        A
      </div>
      <div
        className="px-4 py-3 rounded-2xl rounded-bl-sm"
        style={{ background: "var(--ai-bubble)", border: "1px solid var(--border)" }}
      >
        <div className="flex gap-1.5 items-center h-5">
          {[0, 160, 320].map((d) => (
            <span
              key={d}
              className="w-2 h-2 rounded-full animate-bounce"
              style={{ background: "var(--text-secondary)", animationDelay: `${d}ms` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
