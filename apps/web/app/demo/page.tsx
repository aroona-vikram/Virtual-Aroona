"use client";

import { useRouter } from "next/navigation";

export default function DemoPage() {
  const router = useRouter();

  return (
    <div
      className="flex flex-col items-center justify-center min-h-screen gap-6 px-4 py-8"
      style={{ background: "var(--background)" }}
    >
      {/* Header */}
      <div className="text-center">
        <h1 className="text-2xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
          Virtual Aroona — Demo
        </h1>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
          See the assistant in action
        </p>
      </div>

      {/* Video player */}
      <div
        className="w-full rounded-2xl overflow-hidden"
        style={{
          maxWidth: "900px",
          border: "1px solid var(--border)",
          background: "#000",
        }}
      >
        <video
          src="/demo.mp4"
          controls
          autoPlay
          className="w-full"
          style={{ display: "block", maxHeight: "70vh" }}
        >
          Your browser does not support the video tag.
        </video>
      </div>

      {/* Back link */}
      <button
        onClick={() => router.push("/")}
        className="text-sm"
        style={{ color: "var(--accent)", background: "none", border: "none", cursor: "pointer" }}
      >
        ← Back to home
      </button>
    </div>
  );
}
