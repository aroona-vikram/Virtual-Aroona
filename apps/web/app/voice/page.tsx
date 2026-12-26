"use client";

import Link from "next/dist/client/link";
import { Suspense, lazy } from "react";

const VoiceCall = lazy(() => import("../components/voice/VoiceCall"));

export default function VoicePage() {
  return (
    <div
      className="flex flex-col items-center justify-center min-h-screen"
      style={{ background: "var(--background)" }}
    >
      {/* Back link */}
      <Link
        href="/"
        className="absolute top-5 left-5 text-sm"
        style={{ color: "var(--text-secondary)", textDecoration: "none" }}
      >
        ← Back
      </Link>

      <Suspense fallback={null}>
        {/* VoiceCall renders as full-page on this route — pass a no-op onClose
            (user navigates away via the back arrow instead) */}
        <VoiceCall onClose={() => window.history.back()} fullPage />
      </Suspense>
    </div>
  );
}
