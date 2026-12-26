/**
 * RAG Diagnostic Script
 * Checks if knowledge base is properly set up and retrieval is working
 */

import "dotenv/config";
import pg from "pg";
import { pipeline } from "@xenova/transformers";

const { Client } = pg;

async function main() {
  console.log("🔍 RAG System Diagnostic\n");
  console.log("=" .repeat(60));

  // Check environment
  console.log("\n📋 Environment Check:");
  console.log(`DATABASE_URL: ${process.env.DATABASE_URL ? '✅ Set' : '❌ Missing'}`);
  
  if (!process.env.DATABASE_URL) {
    console.error("\n❌ DATABASE_URL is not set. Cannot proceed.");
    process.exit(1);
  }

  // Connect to database
  console.log("\n🐘 Connecting to PostgreSQL...");
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  
  try {
    await client.connect();
    console.log("✅ Connected successfully");
  } catch (error) {
    console.error("❌ Failed to connect:", error.message);
    process.exit(1);
  }

  // Check knowledge_chunks table
  console.log("\n📊 Knowledge Base Status:");
  try {
    const countResult = await client.query("SELECT COUNT(*) as count FROM knowledge_chunks");
    const count = parseInt(countResult.rows[0].count);
    
    if (count === 0) {
      console.log("❌ No documents in knowledge_chunks table!");
      console.log("\n💡 You need to run: npm run ingest");
    } else {
      console.log(`✅ ${count} document chunks in database`);
      
      // Show sample documents
      const sampleResult = await client.query(`
        SELECT doc_title, LEFT(content, 100) as preview, source_name 
        FROM knowledge_chunks 
        ORDER BY id 
        LIMIT 5
      `);
      
      console.log("\n📚 Sample documents:");
      sampleResult.rows.forEach((row, i) => {
        console.log(`   ${i + 1}. ${row.doc_title}`);
        console.log(`      Source: ${row.source_name}`);
        console.log(`      Preview: ${row.preview}...`);
        console.log();
      });
    }
  } catch (error) {
    console.error("❌ Error checking knowledge_chunks:", error.message);
  }

  // Check voice_system_prompt
  console.log("\n🎤 Voice System Prompt Status:");
  try {
    const promptResult = await client.query(`
      SELECT value, updated_at 
      FROM settings 
      WHERE key = 'voice_system_prompt'
    `);
    
    if (promptResult.rows.length === 0) {
      console.log("⚠️  No voice_system_prompt in database");
      console.log("   Voice service will use fallback prompt");
    } else {
      const prompt = promptResult.rows[0].value;
      console.log(`✅ Voice system prompt configured (${prompt.length} chars)`);
      console.log(`   Updated: ${promptResult.rows[0].updated_at}`);
      console.log(`\n   Preview:\n   ${prompt.substring(0, 200)}...`);
    }
  } catch (error) {
    console.error("❌ Error checking voice_system_prompt:", error.message);
  }

  // Check regular system_prompt
  console.log("\n💬 Chat System Prompt Status:");
  try {
    const promptResult = await client.query(`
      SELECT value, updated_at 
      FROM settings 
      WHERE key = 'system_prompt'
    `);
    
    if (promptResult.rows.length === 0) {
      console.log("⚠️  No system_prompt in database");
    } else {
      const prompt = promptResult.rows[0].value;
      console.log(`✅ Chat system prompt configured (${prompt.length} chars)`);
      console.log(`   Updated: ${promptResult.rows[0].updated_at}`);
    }
  } catch (error) {
    console.error("❌ Error checking system_prompt:", error.message);
  }

  // Test RAG retrieval
  console.log("\n🔎 Testing RAG Retrieval:");
  console.log("   Test query: 'How many years of experience does Aroona have?'");
  
  try {
    console.log("   Loading embedding model...");
    const embedder = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5");
    
    const testQuery = "How many years of experience does Aroona have?";
    const output = await embedder(testQuery, { pooling: "mean", normalize: true });
    const embedding = Array.from(output.data);
    
    console.log("   Searching for relevant chunks...");
    const result = await client.query(
      `SELECT doc_title, content, 1 - (embedding <=> $1::vector) AS similarity
       FROM knowledge_chunks
       ORDER BY embedding <=> $1::vector
       LIMIT 3`,
      [JSON.stringify(embedding)]
    );
    
    if (result.rows.length === 0) {
      console.log("   ❌ No results returned from search");
    } else {
      console.log(`   ✅ Found ${result.rows.length} relevant chunks:\n`);
      result.rows.forEach((row, i) => {
        const similarity = parseFloat(row.similarity);
        const simPercent = (similarity * 100).toFixed(1);
        console.log(`   ${i + 1}. ${row.doc_title}`);
        console.log(`      Similarity: ${simPercent}%`);
        console.log(`      Content preview: ${row.content.substring(0, 150)}...`);
        console.log();
      });
      
      // Check if similarity is too low
      const topSimilarity = parseFloat(result.rows[0].similarity);
      if (topSimilarity < 0.3) {
        console.log("   ⚠️  WARNING: Top similarity score is low (<30%)");
        console.log("      This might cause fallback responses");
      }
    }
  } catch (error) {
    console.error("   ❌ RAG retrieval test failed:", error.message);
  }

  await client.end();
  
  console.log("\n" + "=".repeat(60));
  console.log("\n📝 Summary and Recommendations:\n");
  
  // Give recommendations based on findings
  console.log("1. If knowledge_chunks is empty:");
  console.log("   → Run: npm run ingest");
  console.log();
  console.log("2. If voice_system_prompt is missing:");
  console.log("   → Login to admin panel and configure voice system prompt");
  console.log("   → Or the fallback prompt will be used (might be too restrictive)");
  console.log();
  console.log("3. If similarity scores are low:");
  console.log("   → Check if the right documents are in knowledge/ folder");
  console.log("   → Re-run ingestion after updating documents");
  console.log();
  console.log("4. Test the full pipeline:");
  console.log("   → Start backend: npm run start:dev (in backend folder)");
  console.log("   → Start voice service: python server.py (in voice-service folder)");
  console.log("   → Test with voice interface");
  console.log();
}

main().catch((err) => {
  console.error("\n💥 Diagnostic failed:", err);
  process.exit(1);
});
