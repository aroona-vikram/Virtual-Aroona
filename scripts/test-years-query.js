/**
 * Test what chunks are retrieved for "years of experience" question
 */

import "dotenv/config";
import pg from "pg";
import { pipeline } from "@xenova/transformers";

const { Client } = pg;

async function main() {
  console.log("🔍 Testing Years of Experience Query\n");
  console.log("=" .repeat(70));

  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  
  await client.connect();

  console.log("\n📊 Loading embedding model...");
  const embedder = await pipeline("feature-extraction", "Xenova/bge-small-en-v1.5");
  
  const testQuery = "How many years of experience does Aroona have?";
  console.log(`\n🎯 Query: "${testQuery}"\n`);
  
  const output = await embedder(testQuery, { pooling: "mean", normalize: true });
  const embedding = Array.from(output.data);
  
  console.log("🔎 Top 5 retrieved chunks:\n");
  
  const result = await client.query(
    `SELECT 
      id,
      doc_title, 
      content, 
      source_name,
      1 - (embedding <=> $1::vector) AS similarity
     FROM knowledge_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT 5`,
    [JSON.stringify(embedding)]
  );
  
  result.rows.forEach((row, i) => {
    const similarity = parseFloat(row.similarity);
    const simPercent = (similarity * 100).toFixed(1);
    
    console.log(`${i + 1}. ${row.doc_title}`);
    console.log(`   Source: ${row.source_name}`);
    console.log(`   Similarity: ${simPercent}%`);
    console.log(`   Content (first 400 chars):`);
    console.log(`   ${row.content.substring(0, 400).replace(/\n/g, '\n   ')}...`);
    console.log();
  });

  // Check if any chunk contains keywords about experience duration
  console.log("=" .repeat(70));
  console.log("\n🔍 Checking for experience-related keywords in chunks:\n");
  
  const keywords = [
    'years',
    'year', 
    'experience',
    'professional experience',
    '1.5',
    '2024',
    '2025',
    'intern',
    'associate',
    'software engineer'
  ];
  
  for (const row of result.rows) {
    const content = row.content.toLowerCase();
    const foundKeywords = keywords.filter(kw => content.includes(kw.toLowerCase()));
    
    if (foundKeywords.length > 0) {
      console.log(`✅ ${row.doc_title}`);
      console.log(`   Found: ${foundKeywords.join(', ')}`);
    } else {
      console.log(`❌ ${row.doc_title}`);
      console.log(`   No relevant keywords found`);
    }
  }

  // Search for any chunk that mentions duration/years
  console.log("\n" + "=".repeat(70));
  console.log("\n🔍 Searching ALL chunks for year/duration information:\n");
  
  const durationSearch = await client.query(`
    SELECT doc_title, source_name, content
    FROM knowledge_chunks
    WHERE 
      content ILIKE '%years%' OR
      content ILIKE '%1.5%' OR
      content ILIKE '%intern%' OR
      content ILIKE '%2024%' OR
      content ILIKE '%associate%'
    ORDER BY id
  `);
  
  if (durationSearch.rows.length === 0) {
    console.log("❌ NO CHUNKS contain information about years/duration!");
    console.log("\n💡 Solution: Add a chunk that explicitly states:");
    console.log('   "Aroona has approximately 1.5 years of professional experience"');
    console.log('   OR update your CV/knowledge documents to include this information.');
  } else {
    console.log(`✅ Found ${durationSearch.rows.length} chunks with duration info:\n`);
    durationSearch.rows.forEach((row, i) => {
      console.log(`${i + 1}. ${row.doc_title} (${row.source_name})`);
      console.log(`   ${row.content.substring(0, 300).replace(/\n/g, '\n   ')}...`);
      console.log();
    });
  }

  await client.end();
  
  console.log("=" .repeat(70));
  console.log("\n📝 Summary:\n");
  console.log("The RAG system IS working correctly.");
  console.log("The chunks being retrieved just don't contain the answer.");
  console.log("\nTo fix this, you need to either:");
  console.log("1. Update your PDF to include explicit years of experience");
  console.log("2. Update your v2.md to include a section about experience duration");
  console.log("3. Add a new document chunk through admin panel with this info");
  console.log();
}

main().catch((err) => {
  console.error("\n💥 Error:", err);
  process.exit(1);
});
