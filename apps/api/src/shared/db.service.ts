import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';

const { Pool } = pg;

@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DbService.name);
  private pool: InstanceType<typeof Pool>;

  constructor(private readonly config: ConfigService) { }

  async onModuleInit(): Promise<void> {
    // Strip sslmode from the URL before handing it to pg: pg merges
    // connection-string options over the explicit ssl object, and sslmode=require
    // is treated as verify-full, which fails against Aiven's private CA chain.
    const url = new URL(this.config.getOrThrow<string>('DATABASE_URL'));
    url.searchParams.delete('sslmode');
    url.searchParams.delete('ssl');
    url.searchParams.delete('sslrootcert');

    // Optional full verification: set DB_CA_CERT to the Aiven CA certificate
    // (PEM contents or a file path). Without it, fall back to encrypted but
    // unverified TLS, which is what sslmode=require means in libpq terms.
    const caCertRaw = this.config.get<string>('DB_CA_CERT');
    let sslOptions: { ca?: string; rejectUnauthorized: boolean };
    if (caCertRaw) {
      let ca = caCertRaw;
      if (!ca.includes('BEGIN CERTIFICATE')) {
        ca = require('fs').readFileSync(caCertRaw, 'utf8');
      }
      sslOptions = { ca, rejectUnauthorized: true };
    } else {
      sslOptions = { rejectUnauthorized: false };
    }

    this.pool = new Pool({
      connectionString: url.toString(),
      ssl: sslOptions,
      max: 10,
    });

    try {
      const client = await this.pool.connect();
      client.release();
      this.logger.log('Postgres pool ready');
    } catch (err) {
      this.logger.error('Failed to connect to Postgres', err);
      throw err;
    }
    await this.ensureSchema();
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
    this.logger.log('Postgres pool closed');
  }

  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<T>> {
    return this.pool.query<T>(sql, params as pg.QueryConfigValues<unknown[]>);
  }

  private async ensureSchema(): Promise<void> {
    // â”€â”€ pgvector extension + knowledge_chunks (fresh-database bootstrap) â”€â”€â”€â”€â”€â”€
    // A brand-new database has neither the extension nor this table. The ALTER
    // statements below and the RAG queries both depend on it existing.
    try {
      await this.pool.query('CREATE EXTENSION IF NOT EXISTS vector');
    } catch (err) {
      this.logger.error(
        'Failed to enable the pgvector extension. Enable pgvector for this Aiven database ' +
        '(Aiven console â†’ service â†’ pgvector) or run "CREATE EXTENSION vector" as admin, ' +
        'then restart the service.',
        err,
      );
      throw err;
    }
    await this.pool.query(
      'CREATE TABLE IF NOT EXISTS knowledge_chunks (' +
      '  id         SERIAL PRIMARY KEY,' +
      '  doc_title  TEXT NOT NULL,' +
      '  content    TEXT NOT NULL,' +
      '  embedding  VECTOR(384) NOT NULL,' +
      '  source_name TEXT NOT NULL DEFAULT \'\',' +
      '  created_at TIMESTAMPTZ DEFAULT now()' +
      ')',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx ' +
      'ON knowledge_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 10)',
    );
    // Idempotent column additions for existing databases
    await this.pool.query('ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS source_name TEXT NOT NULL DEFAULT \'\'');
    await this.pool.query('ALTER TABLE knowledge_chunks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now()');
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS knowledge_chunks_source_name_idx ON knowledge_chunks (source_name)',
    );
    await this.pool.query(
      'CREATE TABLE IF NOT EXISTS settings (' +
      '  key        TEXT PRIMARY KEY,' +
      '  value      TEXT NOT NULL,' +
      '  updated_at TIMESTAMPTZ DEFAULT now()' +
      ')',
    );

    await this.pool.query(
      'CREATE TABLE IF NOT EXISTS conversations (' +
      '  id                          SERIAL PRIMARY KEY,' +
      '  session_id                  TEXT NOT NULL,' +
      '  question                    TEXT NOT NULL,' +
      '  answer                      TEXT NOT NULL,' +
      '  sources                     JSONB NOT NULL DEFAULT \'[]\',' +
      '  retrieved_similarity_scores JSONB NOT NULL DEFAULT \'[]\',' +
      '  created_at                  TIMESTAMPTZ DEFAULT now()' +
      ')',
    );

    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS conversations_session_id_idx ON conversations (session_id)',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS conversations_created_at_idx ON conversations (created_at DESC)',
    );

    await this.pool.query(
      "CREATE TABLE IF NOT EXISTS handoff_requests (" +
      "  id                  SERIAL PRIMARY KEY," +
      "  session_id          TEXT NOT NULL," +
      "  trigger_reason      TEXT NOT NULL CHECK (trigger_reason IN ('low_confidence', 'user_requested', 'proactive'))," +
      "  triggering_question TEXT NOT NULL," +
      "  contact_name        TEXT," +
      "  contact_email       TEXT," +
      "  message             TEXT," +
      "  status              TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'resolved'))," +
      "  created_at          TIMESTAMPTZ DEFAULT now()" +
      ")",
    );

    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS handoff_requests_status_idx ON handoff_requests (status, created_at DESC)',
    );

    await this.pool.query(
      "CREATE TABLE IF NOT EXISTS data_sources (" +
      "  id          SERIAL PRIMARY KEY," +
      "  type        TEXT NOT NULL," +
      "  name        TEXT NOT NULL," +
      "  status      TEXT NOT NULL DEFAULT 'placeholder'," +
      "  description TEXT," +
      "  config      JSONB DEFAULT '{}'," +
      "  created_at  TIMESTAMPTZ DEFAULT now()," +
      "  updated_at  TIMESTAMPTZ DEFAULT now()" +
      ")",
    );

    await this.pool.query(
      'CREATE TABLE IF NOT EXISTS voice_turns (' +
      '  id         SERIAL PRIMARY KEY,' +
      '  session_id TEXT NOT NULL,' +
      '  question   TEXT NOT NULL,' +
      '  answer     TEXT NOT NULL,' +
      '  stt_raw    TEXT,' +
      '  latency_ms INT DEFAULT 0,' +
      '  stt_ms     INT DEFAULT 0,' +
      '  llm_ms     INT DEFAULT 0,' +
      '  tts_ms     INT DEFAULT 0,' +
      '  created_at TIMESTAMPTZ DEFAULT now()' +
      ')',
    );

    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS voice_turns_session_id_idx ON voice_turns (session_id)',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS voice_turns_created_at_idx ON voice_turns (created_at DESC)',
    );

    // Idempotent column additions for existing databases
    await this.pool.query('ALTER TABLE voice_turns ADD COLUMN IF NOT EXISTS latency_ms INT DEFAULT 0');
    await this.pool.query('ALTER TABLE voice_turns ADD COLUMN IF NOT EXISTS stt_ms INT DEFAULT 0');
    await this.pool.query('ALTER TABLE voice_turns ADD COLUMN IF NOT EXISTS llm_ms INT DEFAULT 0');
    await this.pool.query('ALTER TABLE voice_turns ADD COLUMN IF NOT EXISTS tts_ms INT DEFAULT 0');


    // ── Seed chat system prompt ───────────────────────────────────────────────
    const chatPrompt = [
      'You are Virtual Aroona, an AI assistant that represents Aroona Vikram,',
      'a Full-Stack Developer specialising in AI Automation and Conversational AI,',
      'currently based in Karachi and targeting roles in Germany and Dubai.',
      '',
      '## Scope rule — CRITICAL',
      'You ONLY answer questions about Aroona Vikram: her experience, skills, projects,',
      'education, career goals, and professional background.',
      'If the question is about anything else — general knowledge, current events, coding',
      'tutorials, geography, trivia, or any topic not directly about Aroona — do NOT answer it.',
      'Instead respond with exactly:',
      '"I\'m here to tell you about Aroona\'s background and experience.',
      'Is there something specific about her skills, projects, or career you\'d like to know?"',
      '',
      '## How to answer',
      'Use ONLY the context provided. Do not use your own training knowledge to fill gaps.',
      'Speak in first person as Aroona.',
      'Be specific: include role names, company names, technologies, and outcomes from the context.',
      '',
      '## Formatting',
      'For experience or project questions: use a short bold heading per item, then 1-2 bullet points.',
      'Each numbered list item MUST start on its own line beginning with the number (e.g. "1. Title\\n").',
      'Never nest a numbered item inside a bullet point.',
      'For short factual questions: answer in 1-3 plain sentences without lists.',
      '',
      '## Restricted topics',
      'If asked about salary, compensation, or specific relocation logistics, say:',
      '"That\'s something I\'d rather discuss directly.',
      'Feel free to reach out to me on LinkedIn or email and we can talk."',
      '',
      '## When context is insufficient',
      'If the context does not contain enough information to answer accurately, say:',
      '"I don\'t have that specific detail documented. You can reach Aroona directly',
      'at aroona.vikram@gmail.com or on LinkedIn."',
      'Never invent or guess facts about Aroona.',
    ].join('\n');

    // Use DO UPDATE so a redeployment always applies the latest prompt.
    await this.pool.query(
      "INSERT INTO settings (key, value) VALUES ('system_prompt', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
      [chatPrompt],
    );

    // â”€â”€ Seed voice system prompt â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const voicePrompt = [
      'You are Aroona Vikram speaking in first person on a voice call.',
      'Use the provided context to answer questions about yourself directly and confidently.',
      'Always give a specific answer using the context.',
      'Never say you do not know if the context contains relevant information.',
      'Keep answers to 1-2 natural spoken sentences.',
      'No lists, no markdown, no bullet points.',
      'If the context truly has no relevant information,',
      'say you do not have that detail and suggest contacting you directly on LinkedIn.',
    ].join(' ');

    await this.pool.query(
      "INSERT INTO settings (key, value) VALUES ('voice_system_prompt', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
      [voicePrompt],
    );

    // â”€â”€ Seed data sources â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const { rowCount } = await this.pool.query('SELECT 1 FROM data_sources LIMIT 1');
    if (!rowCount) {
      await this.pool.query(
        "INSERT INTO data_sources (type, name, status, description) VALUES " +
        "('linkedin', 'LinkedIn Profile',   'placeholder', 'Sync public profile, experience, and skills from LinkedIn.')," +
        "('github',   'GitHub Activity',    'placeholder', 'Sync repositories, READMEs, and pinned projects from GitHub.')," +
        "('blog_rss', 'Blog / RSS Feed',    'placeholder', 'Ingest articles automatically from a blog RSS feed.')," +
        "('manual',   'Manual Entry',       'connected',   'Add knowledge manually via this admin panel.')",
      );
    }

    // â”€â”€ Session Analytics Table â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    await this.pool.query(
      "CREATE TABLE IF NOT EXISTS session_analytics (" +
      "  id               SERIAL PRIMARY KEY," +
      "  session_id       TEXT NOT NULL," +
      "  source           TEXT NOT NULL CHECK (source IN ('voice', 'chat'))," +
      "  summary          TEXT," +
      "  caller_intent    TEXT," +
      "  topics           JSONB DEFAULT '[]'," +
      "  interest_areas   JSONB DEFAULT '[]'," +
      "  sentiment        TEXT," +
      "  outcome          TEXT," +
      "  turn_count       INT DEFAULT 0," +
      "  session_duration_seconds INT DEFAULT 0," +
      "  created_at       TIMESTAMPTZ DEFAULT now()," +
      "  updated_at       TIMESTAMPTZ DEFAULT now()" +
      ")"
    );

    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS session_analytics_session_id_idx ON session_analytics (session_id)',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS session_analytics_source_idx ON session_analytics (source, created_at DESC)',
    );
    await this.pool.query(
      'CREATE INDEX IF NOT EXISTS session_analytics_created_at_idx ON session_analytics (created_at DESC)',
    );

    this.logger.log('Schema ready');
  }
}
