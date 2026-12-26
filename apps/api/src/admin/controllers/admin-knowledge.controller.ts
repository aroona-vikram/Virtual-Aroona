import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { memoryStorage } from 'multer';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiProperty,
} from '@nestjs/swagger';
import { AdminAuthGuard } from '../guards/admin-auth.guard';
import { DbService } from '../../shared/db.service';
import { EmbeddingService } from '../../shared/embedding.service';

// ─── DTOs ─────────────────────────────────────────────────────────────────────

export class UpsertDocDto {
  @ApiProperty({
    description: 'Document title — used as the chunk heading in retrieval results.',
    maxLength: 500,
    example: 'React and TypeScript Skills',
  })
  @IsString() @IsNotEmpty() @MaxLength(500)
  title!: string;

  @ApiProperty({
    description: 'Full document content. Will be embedded and stored for vector search.',
    example: 'Aroona has 4 years of experience with React, TypeScript, and Next.js...',
  })
  @IsString() @IsNotEmpty()
  content!: string;
}

// ─── Interfaces ───────────────────────────────────────────────────────────────

interface KnowledgeRow {
  id: number;
  doc_title: string;
  content: string;
  source_name: string;
  created_at: string;
}

type UploadedKnowledgeFile = {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
};

// ─── Text extraction helpers ──────────────────────────────────────────────────

function chunkText(text: string, chunkWords = 800, overlapWords = 100): string[] {
  const words  = text.split(/\s+/).filter(Boolean);
  const chunks: string[] = [];
  let start = 0;
  while (start < words.length) {
    const end   = Math.min(start + chunkWords, words.length);
    const chunk = words.slice(start, end).join(' ').trim();
    if (chunk.length > 50) chunks.push(chunk);
    if (end === words.length) break;
    start += chunkWords - overlapWords;
  }
  return chunks.length ? chunks : [text.trim()];
}

async function extractText(
  buffer: Buffer,
  mimetype: string,
  originalname: string,
): Promise<string> {
  const ext = originalname.split('.').pop()?.toLowerCase() ?? '';

  if (mimetype === 'text/markdown' || mimetype === 'text/plain' || ext === 'md' || ext === 'txt') {
    return buffer.toString('utf-8');
  }

  if (
    mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    const mammothMod = (await import('mammoth')) as any;
    const mammoth = mammothMod.default ?? mammothMod;
    const result  = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  if (mimetype === 'application/pdf' || ext === 'pdf') {
    const pdfMod   = (await import('pdf-parse')) as any;
    const pdfParse = (pdfMod.default ?? pdfMod) as (buf: Buffer) => Promise<{ text: string }>;
    const result   = await pdfParse(buffer);
    return result.text;
  }

  if (
    ext === 'xlsx' || ext === 'xls' || ext === 'csv' ||
    mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimetype === 'application/vnd.ms-excel' ||
    mimetype === 'text/csv'
  ) {
    const xlsxMod = (await import('xlsx')) as any;
    const XLSX    = (xlsxMod.default ?? xlsxMod) as any;
    const wb      = XLSX.read(buffer, { type: 'buffer' });
    const lines: string[] = [];
    for (const sheetName of wb.SheetNames) {
      const ws   = wb.Sheets[sheetName];
      const rows = (XLSX.utils.sheet_to_json(ws, { defval: '' }) ?? []) as Record<string, unknown>[];
      for (const row of rows) {
        lines.push(Object.values(row).join('\t'));
      }
    }
    return lines.join('\n');
  }

  throw new Error(`Unsupported file type: ${ext || mimetype}`);
}

// ─── Controller ───────────────────────────────────────────────────────────────

@ApiTags('admin-knowledge')
@ApiCookieAuth('aroona.sid')
@UseGuards(AdminAuthGuard)
@Controller('admin/knowledge')
export class AdminKnowledgeController {
  constructor(
    private readonly db: DbService,
    private readonly embedding: EmbeddingService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List all knowledge chunks',
    description: 'Returns all chunks with a 200-character content preview, source file name, and metadata. Ordered by source name then creation date.',
  })
  @ApiResponse({
    status: 200,
    description: 'Array of knowledge chunk summaries.',
    schema: {
      example: [{
        id: 1,
        doc_title: 'React and TypeScript Skills',
        source_name: 'skills.md',
        preview: 'Aroona has 4 years of experience with React...',
        created_at: '2026-08-01T10:00:00.000Z',
      }],
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async listAll() {
    const result = await this.db.query<{
      id: number;
      doc_title: string;
      source_name: string;
      preview: string;
      created_at: string;
    }>(
      'SELECT id, doc_title, source_name, LEFT(content, 200) AS preview, created_at ' +
      'FROM knowledge_chunks ' +
      'WHERE source_name IS NOT NULL AND source_name != \'\' ' +
      'ORDER BY source_name ASC, created_at DESC, id DESC',
    );
    return result.rows;
  }

  @Get('sources')
  @ApiOperation({
    summary: 'List knowledge source files',
    description: 'Returns each unique uploaded source file with its total chunk count and first-upload date. Used to drive the grouped delete UI.',
  })
  @ApiResponse({
    status: 200,
    description: 'Source file list.',
    schema: {
      example: [{
        source_name: 'skills.md',
        chunk_count: 3,
        first_created: '2026-08-01T10:00:00.000Z',
      }],
    },
  })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async listSources() {
    const result = await this.db.query<{
      source_name: string;
      chunk_count: string;
      first_created: string;
    }>(
      'SELECT source_name, COUNT(*) AS chunk_count, MIN(created_at) AS first_created ' +
      'FROM knowledge_chunks ' +
      'WHERE source_name IS NOT NULL AND source_name != \'\' ' +
      'GROUP BY source_name ' +
      'ORDER BY first_created DESC',
    );
    return result.rows.map((r) => ({
      source_name:   r.source_name,
      chunk_count:   parseInt(r.chunk_count, 10),
      first_created: r.first_created,
    }));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single knowledge chunk', description: 'Returns the full content of one chunk by its ID.' })
  @ApiParam({ name: 'id', description: 'Chunk ID.', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Full chunk record.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Chunk not found.' })
  async getOne(@Param('id', ParseIntPipe) id: number) {
    const result = await this.db.query<KnowledgeRow>(
      'SELECT id, doc_title, content, source_name, created_at FROM knowledge_chunks WHERE id = $1',
      [id],
    );
    if (!result.rows.length) throw new NotFoundException(`Document ${id} not found`);
    return result.rows[0];
  }

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage() }))
  @ApiOperation({
    summary: 'Upload a document to the knowledge base',
    description:
      'Accepts PDF, DOCX, Markdown, TXT, XLSX, XLS, or CSV. ' +
      'The file is parsed, split into ~800-word chunks with ~100-word overlap, embedded via the local bge-small-en-v1.5 model, and stored. ' +
      'All chunks share the original filename as `source_name` for grouped deletion.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    description: 'File to upload.',
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary', description: 'Supported: .pdf, .docx, .md, .txt, .xlsx, .xls, .csv' },
      },
      required: ['file'],
    },
  })
  @ApiResponse({
    status: 201,
    description: 'File parsed and all chunks embedded successfully.',
    schema: { example: { ok: true, source_name: 'skills.pdf', chunks_created: 3, ids: [1, 2, 3] } },
  })
  @ApiResponse({ status: 400, description: 'No file provided, file contained no extractable text, or unsupported file type.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async upload(@UploadedFile() file: UploadedKnowledgeFile) {
    if (!file) throw new NotFoundException('No file provided');

    const sourceName = file.originalname;
    const rawText    = await extractText(file.buffer, file.mimetype, file.originalname);
    if (!rawText.trim()) throw new NotFoundException('File contained no extractable text');

    const chunks = chunkText(rawText);

    const inserted: number[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const chunkTitle = chunks.length === 1
        ? sourceName
        : `${sourceName} (part ${i + 1}/${chunks.length})`;

      const vec = await this.embedding.embedDocument(chunkTitle, chunks[i]);
      const res = await this.db.query<{ id: number }>(
        'INSERT INTO knowledge_chunks (doc_title, content, embedding, source_name) ' +
        'VALUES ($1, $2, $3, $4) RETURNING id',
        [chunkTitle, chunks[i], JSON.stringify(vec), sourceName],
      );
      inserted.push(res.rows[0].id);
    }

    return { ok: true, source_name: sourceName, chunks_created: inserted.length, ids: inserted };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a manual knowledge chunk',
    description: 'Adds a single chunk to the knowledge base manually. The chunk is embedded immediately.',
  })
  @ApiBody({ type: UpsertDocDto })
  @ApiResponse({ status: 201, description: 'Chunk created and embedded.', schema: { example: { id: 42, created_at: '2026-08-29T10:00:00.000Z' } } })
  @ApiResponse({ status: 400, description: 'Title or content is empty.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async create(@Body() body: UpsertDocDto) {
    if (!body.title || body.title.trim() === '') {
      throw new NotFoundException('Title cannot be empty');
    }
    const sourceName   = body.title.trim();
    const embeddingVec = await this.embedding.embedDocument(body.title, body.content);
    const result       = await this.db.query<{ id: number; created_at: string }>(
      'INSERT INTO knowledge_chunks (doc_title, content, embedding, source_name) ' +
      'VALUES ($1, $2, $3, $4) RETURNING id, created_at',
      [body.title, body.content, JSON.stringify(embeddingVec), sourceName],
    );
    return { id: result.rows[0].id, created_at: result.rows[0].created_at };
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Edit and re-embed a knowledge chunk',
    description: 'Updates the title and content of an existing chunk and re-generates its embedding vector.',
  })
  @ApiParam({ name: 'id', description: 'Chunk ID to update.', type: Number, example: 1 })
  @ApiBody({ type: UpsertDocDto })
  @ApiResponse({ status: 200, description: 'Chunk updated and re-embedded.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Chunk not found.' })
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: UpsertDocDto) {
    const existing = await this.db.query<{ source_name: string }>(
      'SELECT source_name FROM knowledge_chunks WHERE id = $1',
      [id],
    );
    if (!existing.rows.length) throw new NotFoundException(`Document ${id} not found`);

    const embeddingVec = await this.embedding.embedDocument(body.title, body.content);
    await this.db.query(
      'UPDATE knowledge_chunks SET doc_title = $1, content = $2, embedding = $3 WHERE id = $4',
      [body.title, body.content, JSON.stringify(embeddingVec), id],
    );
    return { ok: true };
  }

  @Delete('by-source/:sourceName')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Delete all chunks from a source file',
    description: 'Removes every chunk that was ingested from the specified source file. Use this to cleanly replace a file by deleting then re-uploading.',
  })
  @ApiParam({ name: 'sourceName', description: 'Source file name (URL-encoded if it contains spaces or special characters).', example: 'skills.pdf' })
  @ApiResponse({ status: 200, description: 'All matching chunks deleted.', schema: { example: { ok: true, deleted: 3 } } })
  @ApiResponse({ status: 400, description: 'Source name is empty.' })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  async removeBySource(@Param('sourceName') sourceName: string) {
    if (!sourceName || sourceName.trim() === '') {
      throw new NotFoundException('Source name is required');
    }
    const decoded = decodeURIComponent(sourceName);
    const result  = await this.db.query(
      'DELETE FROM knowledge_chunks WHERE source_name = $1',
      [decoded],
    );
    return { ok: true, deleted: result.rowCount ?? 0 };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a single knowledge chunk', description: 'Permanently removes one chunk by its ID.' })
  @ApiParam({ name: 'id', description: 'Chunk ID to delete.', type: Number, example: 1 })
  @ApiResponse({ status: 200, description: 'Chunk deleted.', schema: { example: { ok: true } } })
  @ApiResponse({ status: 401, description: 'Not authenticated.' })
  @ApiResponse({ status: 404, description: 'Chunk not found.' })
  async remove(@Param('id', ParseIntPipe) id: number) {
    const result = await this.db.query('DELETE FROM knowledge_chunks WHERE id = $1', [id]);
    if (result.rowCount === 0) throw new NotFoundException(`Document ${id} not found`);
    return { ok: true };
  }
}
