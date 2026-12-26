import "dotenv/config";
import fs from "fs";
import pg from "pg";

const { Client } = pg;

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("Missing DATABASE_URL in .env — copy .env.example to .env and fill it in first.");
    process.exit(1);
  }

  const client = new Client({
    connectionString: process.env.DATABASE_URL.replace(/([?&])sslmode=[^&]*/g, ""),
    ssl: { rejectUnauthorized: false }, // Aiven requires SSL; this keeps it simple for a personal project
  });

  await client.connect();
  console.log("Connected to Aiven Postgres.");

  const sql = fs.readFileSync(new URL("./schema.sql", import.meta.url), "utf-8");
  await client.query(sql);
  console.log("Schema applied: knowledge_chunks table + index ready.");

  await client.end();
}

main().catch((err) => {
  console.error("Failed to set up schema:", err);
  process.exit(1);
});
