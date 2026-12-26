/**
 * Re-ingest the updated knowledge base via the admin API.
 *
 * Usage:
 *   ADMIN_PASSWORD=<your-password> node reingest-knowledge.js
 *
 * Optional overrides:
 *   BACKEND_URL=http://localhost:3000            (default: local backend)
 *   KB_FILE=path/to/your-knowledge-base.md
 */

import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BACKEND_URL = process.env.BACKEND_URL || "http://localhost:3000";
const KB_FILE =
  process.env.KB_FILE ||
  path.join(__dirname, "..", "sample-data", "knowledge-sample.md");

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SOURCE_NAME    = path.basename(KB_FILE);

if (!ADMIN_PASSWORD) {
  console.error("❌  ADMIN_PASSWORD env var is required.");
  console.error("    Usage: ADMIN_PASSWORD=<password> node reingest-knowledge.js");
  process.exit(1);
}

if (!fs.existsSync(KB_FILE)) {
  console.error(`❌  Knowledge base file not found: ${KB_FILE}`);
  process.exit(1);
}

// ── helpers ───────────────────────────────────────────────────────────────────

async function json(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch { return text; }
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log(`\n🔄  Re-ingesting knowledge base`);
  console.log(`    Backend : ${BACKEND_URL}`);
  console.log(`    File    : ${KB_FILE}\n`);

  // 1. Health check
  const health = await fetch(`${BACKEND_URL}/health`);
  if (!health.ok) {
    console.error("❌  Backend is not responding. Try again once Render wakes it up.");
    process.exit(1);
  }
  console.log("✅  Backend is alive");

  // 2. Admin login — get session cookie
  const loginRes = await fetch(`${BACKEND_URL}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: ADMIN_PASSWORD }),
  });
  if (!loginRes.ok) {
    const body = await json(loginRes);
    console.error("❌  Admin login failed:", body);
    process.exit(1);
  }
  const setCookie = loginRes.headers.get("set-cookie");
  if (!setCookie) {
    console.error("❌  No session cookie returned from login.");
    process.exit(1);
  }
  // Extract the aroona.sid=<value> part only
  const sessionCookie = setCookie.split(";")[0];
  console.log("✅  Admin login successful");

  // 3. Delete existing chunks for this source file
  const deleteRes = await fetch(
    `${BACKEND_URL}/admin/knowledge/by-source/${encodeURIComponent(SOURCE_NAME)}`,
    { method: "DELETE", headers: { Cookie: sessionCookie } }
  );
  const deleteBody = await json(deleteRes);
  if (deleteRes.ok) {
    console.log(`✅  Deleted ${deleteBody.deleted ?? 0} existing chunks for "${SOURCE_NAME}"`);
  } else {
    // 404 just means no chunks existed yet — fine to continue
    console.log(`ℹ️   No existing chunks to delete (${deleteRes.status})`);
  }

  // 4. Upload the updated knowledge base file
  console.log(`\n📤  Uploading "${SOURCE_NAME}" …`);
  const fileBuffer = fs.readFileSync(KB_FILE);
  const formData = new FormData();
  formData.append(
    "file",
    new Blob([fileBuffer], { type: "text/markdown" }),
    SOURCE_NAME
  );

  const uploadRes = await fetch(`${BACKEND_URL}/admin/knowledge/upload`, {
    method: "POST",
    headers: { Cookie: sessionCookie },
    body: formData,
  });
  const uploadBody = await json(uploadRes);

  if (!uploadRes.ok) {
    console.error("❌  Upload failed:", uploadBody);
    process.exit(1);
  }

  console.log(`✅  Upload complete`);
  console.log(`    Chunks created : ${uploadBody.chunks_created}`);
  console.log(`    Chunk IDs      : ${uploadBody.ids?.slice(0, 5).join(", ")}${uploadBody.ids?.length > 5 ? "…" : ""}`);

  // 5. Verify
  const listRes = await fetch(`${BACKEND_URL}/admin/knowledge/sources`, {
    headers: { Cookie: sessionCookie },
  });
  const sources = await json(listRes);
  const thisSrc = sources.find?.((s) => s.source_name === SOURCE_NAME);
  if (thisSrc) {
    console.log(`\n📊  Verified in DB: "${SOURCE_NAME}" → ${thisSrc.chunk_count} chunks`);
  }

  // 6. Logout
  await fetch(`${BACKEND_URL}/admin/logout`, {
    method: "POST",
    headers: { Cookie: sessionCookie },
  });

  console.log(`\n🎉  Done! The updated knowledge base is live.`);
  console.log(`    Changes take effect on the next chat request — no restart needed.\n`);
}

main().catch((err) => {
  console.error("\n💥  Unexpected error:", err);
  process.exit(1);
});
