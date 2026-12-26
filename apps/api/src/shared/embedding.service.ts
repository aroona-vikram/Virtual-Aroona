import { Injectable, Logger } from '@nestjs/common';
import * as path from 'path';
import * as os from 'os';

type PipelineFn = (...args: Parameters<typeof import('@huggingface/transformers')['pipeline']>) => ReturnType<typeof import('@huggingface/transformers')['pipeline']>;
type PipelineType = Awaited<ReturnType<typeof import('@huggingface/transformers')['pipeline']>>;

/**
 * Shared singleton wrapper around the bge-small-en-v1.5 embedding model.
 *
 * Loads lazily on first use — NOT at module init — so the HTTP server binds
 * to its port immediately and Render's health check passes within seconds.
 * A background warm-up is triggered from main.ts after app.listen() returns.
 */
@Injectable()
export class EmbeddingService {
  private readonly logger = new Logger(EmbeddingService.name);
  private embedder: PipelineType | null = null;
  private loadPromise: Promise<void> | null = null;

  /** Call once after app.listen() to warm the model in the background. */
  warmUp(): void {
    this.loadModel().catch((err) =>
      this.logger.error('Background model warm-up failed', err),
    );
  }

  private async loadModel(): Promise<void> {
    if (this.embedder) return;
    // Deduplicate concurrent callers — only one load runs at a time.
    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        this.logger.log('Loading embedding model (Xenova/bge-small-en-v1.5)...');
        const { env, pipeline } = (await import('@huggingface/transformers')) as {
          env: any;
          pipeline: PipelineFn;
        };
        env.cacheDir = path.join(os.homedir(), '.cache', 'transformers');
        this.embedder = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5');
        this.logger.log('Embedding model ready');
      })();
    }
    await this.loadPromise;
  }

  async embedQuery(text: string): Promise<number[]> {
    await this.loadModel();
    const prefixedText = `Represent this sentence for searching relevant passages: ${text}`;
    return this.runEmbedding(prefixedText);
  }

  async embedDocument(title: string, content: string): Promise<number[]> {
    await this.loadModel();
    const textToEmbed = `${title}\n\n${content}`;
    return this.runEmbedding(textToEmbed);
  }

  private async runEmbedding(text: string): Promise<number[]> {
    if (!this.embedder) throw new Error('Embedding model not loaded');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const output = (await (this.embedder as any)(text, {
      pooling: 'mean',
      normalize: true,
    })) as { data: Float32Array };
    return Array.from(output.data);
  }
}
