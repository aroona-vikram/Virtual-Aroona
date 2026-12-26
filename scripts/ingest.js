import "dotenv/config";
import fs from "fs";
import pg from "pg";
import { pipeline } from "@xenova/transformers";

const { Client } = pg;
const KNOWLEDGE_DIR = new URL(process.env.KNOWLEDGE_DIR ?? "../sample-data/", import.meta.url);

// Skip documents that are behavior rules, not factual knowledge
const SKIP_PATTERNS = [
  "BEHAVIOR RULE",
  "Salary and Relocation Redirect Rule",
  "Compensation and Logistics Questions"
];

// Splits a knowledge-base markdown file into one chunk per "## Doc N: Title" section.
function splitIntoDocs(rawText, sourceFile) {
  const parts = rawText.split(/\n## /).slice(1); // drop the H1 title before the first "## Doc"
  return parts.map((part) => {
    const [firstLine, ...rest] = part.split("\n");
    const title = firstLine.trim();
    const content = rest.join("\n").replace(/^---\s*$/gm, "").trim();
    return { title, content, sourceFile };
  });
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("❌ Missing DATABASE_URL in .env — copy .env.example to .env and fill it in first.");
    process.exit(1);
  }

  console.log("🤖 Loading local embedding model (first run downloads it, ~130MB, then it's cached)...");
  const embedder = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5");

  const files = fs.readdirSync(KNOWLEDGE_DIR).filter((f) => f.endsWith(".md"));
  if (files.length === 0) {
    console.error(`❌ No .md files found in ${KNOWLEDGE_DIR.pathname}. Add your knowledge base files there first.`);
    process.exit(1);
  }

  console.log(`📚 Found ${files.length} knowledge base files:`);
  files.forEach(file => console.log(`   - ${file}`));
  console.log();

  let allDocs = [];
  let skippedDocs = [];

  for (const file of files) {
    const fileUrl = new URL(file, KNOWLEDGE_DIR); // correctly handles Windows drive letters, unlike manual path.join
    const raw = fs.readFileSync(fileUrl, "utf-8");
    const docs = splitIntoDocs(raw, file);
    
    console.log(`📄 Processing ${file}: found ${docs.length} documents`);
    
    // Filter out behavior rules and implementation notes
    const filtered = docs.filter((d) => {
      const shouldSkip = SKIP_PATTERNS.some(pattern => d.title.includes(pattern));
      if (shouldSkip) {
        console.log(`   ⏭️  Skipping: ${d.title} (behavior rule)`);
        skippedDocs.push(d.title);
        return false;
      }
      return true;
    });
    
    allDocs = allDocs.concat(filtered);
    console.log(`   ✅ ${filtered.length} documents will be embedded\n`);
  }

  console.log(`📊 Summary:`);
  console.log(`   📝 Total documents found: ${allDocs.length + skippedDocs.length}`);
  console.log(`   ✅ Documents to embed: ${allDocs.length}`);
  console.log(`   ⏭️  Skipped (behavior rules): ${skippedDocs.length}`);
  console.log();

  const client = new Client({
    connectionString: process.env.DATABASE_URL.replace(/([?&])sslmode=[^&]*/g, ""),
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log("🐘 Connected to PostgreSQL database");

  // Clear existing rows so re-running ingest doesn't duplicate everything.
  console.log("🗑️  Clearing existing knowledge chunks...");
  await client.query("DELETE FROM knowledge_chunks;");

  let processedCount = 0;
  for (const doc of allDocs) {
    try {
      // Embed "title + content" together, not content alone — the title often carries the
      // strongest match signal (e.g. "Why RAG Instead of Fine-Tuning" directly matches a
      // question asking exactly that), and a long paragraph body alone can dilute it.
      const textToEmbed = `${doc.title}\n\n${doc.content}`;
      const output = await embedder(textToEmbed, { pooling: "mean", normalize: true });
      const embedding = Array.from(output.data); // 384-length float array

      await client.query(
        `INSERT INTO knowledge_chunks (doc_title, content, embedding, source_name) VALUES ($1, $2, $3, $4)`,
        [doc.title, doc.content, JSON.stringify(embedding), doc.sourceFile]
      );
      
      processedCount++;
      console.log(`   ✅ [${processedCount}/${allDocs.length}] ${doc.title}`);
    } catch (error) {
      console.error(`   ❌ Failed to embed: ${doc.title} - ${error.message}`);
    }
  }

  // Verify results
  const countResult = await client.query("SELECT COUNT(*) as count FROM knowledge_chunks");
  const sampleResult = await client.query("SELECT doc_title FROM knowledge_chunks LIMIT 3");
  
  await client.end();

  console.log(`\n🎉 Ingestion Complete!`);
  console.log(`📊 Final Results:`);
  console.log(`   ✅ Successfully embedded: ${processedCount}/${allDocs.length} documents`);
  console.log(`   🗄️  Stored in database: ${countResult.rows[0].count} chunks`);
  
  if (sampleResult.rows.length > 0) {
    console.log(`\n📋 Sample embedded documents:`);
    sampleResult.rows.forEach((row, i) => {
      console.log(`   ${i + 1}. ${row.doc_title}`);
    });
  }

  console.log(`\n🚀 Knowledge base ready! Next steps:`);
  console.log(`   1. Run "npm run test" to validate retrieval quality`);
  console.log(`   2. Test with production scenarios using "node test-production-scenarios.js"`);
}

main().catch((err) => {
  console.error("💥 Ingestion failed:", err);
  process.exit(1);
});