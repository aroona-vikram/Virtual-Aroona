/**
 * Knowledge Base Cleanup Script
 * Shows what's in the database and helps clean up old documents
 */

import "dotenv/config";
import pg from "pg";

const { Client } = pg;

async function main() {
  console.log("🗄️  Knowledge Base Cleanup Tool\n");
  console.log("=" .repeat(70));

  if (!process.env.DATABASE_URL) {
    console.error("\n❌ DATABASE_URL is not set.");
    process.exit(1);
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  
  await client.connect();
  console.log("✅ Connected to database\n");

  // Get all documents grouped by source
  const sourcesResult = await client.query(`
    SELECT 
      source_name, 
      COUNT(*) as chunk_count,
      MIN(created_at) as first_created,
      MAX(created_at) as last_created
    FROM knowledge_chunks 
    WHERE source_name IS NOT NULL AND source_name != ''
    GROUP BY source_name 
    ORDER BY first_created DESC
  `);

  console.log("📚 Current Documents in Database:\n");
  
  if (sourcesResult.rows.length === 0) {
    console.log("   (empty - no documents found)");
  } else {
    sourcesResult.rows.forEach((row, i) => {
      console.log(`${i + 1}. Source: ${row.source_name}`);
      console.log(`   Chunks: ${row.chunk_count}`);
      console.log(`   First created: ${new Date(row.first_created).toLocaleString()}`);
      console.log(`   Last updated: ${new Date(row.last_created).toLocaleString()}`);
      console.log();
    });
  }

  // Show total
  const totalResult = await client.query("SELECT COUNT(*) as total FROM knowledge_chunks");
  const total = parseInt(totalResult.rows[0].total);
  console.log("─".repeat(70));
  console.log(`📊 Total chunks in database: ${total}\n`);

  // Show sample content from each source
  console.log("📄 Preview of each document:\n");
  for (const source of sourcesResult.rows) {
    const sampleResult = await client.query(`
      SELECT doc_title, LEFT(content, 200) as preview
      FROM knowledge_chunks
      WHERE source_name = $1
      LIMIT 1
    `, [source.source_name]);
    
    if (sampleResult.rows.length > 0) {
      console.log(`📌 ${source.source_name}:`);
      console.log(`   Title: ${sampleResult.rows[0].doc_title}`);
      console.log(`   Preview: ${sampleResult.rows[0].preview}...`);
      console.log();
    }
  }

  await client.end();

  console.log("=" .repeat(70));
  console.log("\n💡 How to clean up:\n");
  console.log("1. Delete documents through the Admin Panel:");
  console.log("   - Go to http://localhost:3001/admin/knowledge");
  console.log("   - Click the delete button next to unwanted documents");
  console.log();
  console.log("2. Or use the API directly:");
  console.log("   - DELETE /admin/knowledge/by-source/:sourceName");
  console.log("   - You need to be logged in as admin");
  console.log();
  console.log("3. To delete ALL and start fresh:");
  console.log("   - Use PostgreSQL client: DELETE FROM knowledge_chunks;");
  console.log("   - Then upload only your PDF and v2.md through admin panel");
  console.log();
}

main().catch((err) => {
  console.error("\n💥 Error:", err);
  process.exit(1);
});
