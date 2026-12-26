/**
 * Compare chat vs voice system prompts and configuration
 */

import "dotenv/config";
import pg from "pg";

const { Client } = pg;

async function main() {
  console.log("🔍 Comparing Chat vs Voice Configuration\n");
  console.log("=".repeat(70));

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  
  await client.connect();

  // Get chat system prompt
  console.log("\n💬 CHAT SYSTEM PROMPT:\n");
  const chatPrompt = await client.query(`
    SELECT value, LENGTH(value) as length, updated_at
    FROM settings 
    WHERE key = 'system_prompt'
  `);
  
  if (chatPrompt.rows.length > 0) {
    console.log(`Length: ${chatPrompt.rows[0].length} characters`);
    console.log(`Updated: ${chatPrompt.rows[0].updated_at}`);
    console.log("\nContent:");
    console.log("-".repeat(70));
    console.log(chatPrompt.rows[0].value);
    console.log("-".repeat(70));
  } else {
    console.log("❌ No chat system prompt found");
  }

  // Get voice system prompt
  console.log("\n\n🎤 VOICE SYSTEM PROMPT:\n");
  const voicePrompt = await client.query(`
    SELECT value, LENGTH(value) as length, updated_at
    FROM settings 
    WHERE key = 'voice_system_prompt'
  `);
  
  if (voicePrompt.rows.length > 0) {
    console.log(`Length: ${voicePrompt.rows[0].length} characters`);
    console.log(`Updated: ${voicePrompt.rows[0].updated_at}`);
    console.log("\nContent:");
    console.log("-".repeat(70));
    console.log(voicePrompt.rows[0].value);
    console.log("-".repeat(70));
  } else {
    console.log("❌ No voice system prompt found");
  }

  await client.end();

  // Compare model configuration
  console.log("\n\n⚙️  MODEL CONFIGURATION:\n");
  console.log("-".repeat(70));
  console.log(`Chat Model: ${process.env.OPENROUTER_MODEL || 'not set'}`);
  console.log(`Voice Model: ${process.env.OPENROUTER_VOICE_MODEL || 'not set'}`);
  console.log("-".repeat(70));

  console.log("\n\n📊 KEY DIFFERENCES:\n");
  console.log("1. Models: Chat and Voice use different LLM models");
  console.log("2. Prompts: Different system prompts optimized for each mode");
  console.log("3. Temperature: Voice uses lower temperature (0.1 vs 0.7)");
  console.log("4. Max Tokens: Both use 400 tokens");
  console.log("\n💡 If voice gives fallback but chat works, the issue is likely:");
  console.log("   - Voice system prompt is TOO RESTRICTIVE");
  console.log("   - Voice model is more conservative/cautious");
  console.log("   - Voice prompt explicitly tells it to say fallback message");
}

main().catch((err) => {
  console.error("\n💥 Error:", err);
  process.exit(1);
});
