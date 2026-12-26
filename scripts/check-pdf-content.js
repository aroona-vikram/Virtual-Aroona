/**
 * Check what's actually in the PDF chunk
 */

import "dotenv/config";
import pg from "pg";

const { Client } = pg;

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  
  await client.connect();

  console.log("📄 PDF Chunk Content:\n");
  console.log("=".repeat(70));
  
  const result = await client.query(`
    SELECT doc_title, content, LENGTH(content) as content_length
    FROM knowledge_chunks
    WHERE source_name = 'Aroona_Vikram_FullStack.pdf'
    ORDER BY id
  `);
  
  if (result.rows.length === 0) {
    console.log("❌ No PDF chunks found!");
  } else {
    result.rows.forEach((row, i) => {
      console.log(`\nChunk ${i + 1}: ${row.doc_title}`);
      console.log(`Length: ${row.content_length} characters`);
      console.log("\nFull Content:");
      console.log("-".repeat(70));
      console.log(row.content);
      console.log("-".repeat(70));
    });
  }

  await client.end();
}

main().catch((err) => {
  console.error("\n💥 Error:", err);
  process.exit(1);
});
