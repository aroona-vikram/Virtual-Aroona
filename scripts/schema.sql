-- Run this once against your Aiven Postgres instance.
-- pgvector is already enabled on your instance (confirmed).

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id SERIAL PRIMARY KEY,
  doc_title TEXT NOT NULL,          -- e.g. "Doc 1: The Conversational AI Agent (Takaful Bazaar)"
  content TEXT NOT NULL,            -- the actual chunk text
  embedding VECTOR(384) NOT NULL,   -- 384 dims = Xenova/bge-small-en-v1.5 output size
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Index for fast similarity search (cosine distance).
-- ivfflat needs at least some rows to build well, but is safe to create now for a small dataset like this.
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
  ON knowledge_chunks
  USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 10);
