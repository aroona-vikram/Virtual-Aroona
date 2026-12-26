import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import session from 'express-session';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { EmbeddingService } from './shared/embedding.service';
import { SessionAnalyticsSchedulerService } from './shared/session-analytics-scheduler.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Trust Render/Cloudflare's proxy so Express knows the original request was HTTPS
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Session middleware — must be registered before any route handler
  const sessionSecret = process.env.SESSION_SECRET;
  if (!sessionSecret) {
    throw new Error('SESSION_SECRET env var is required');
  }

  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    session({
      secret: sessionSecret,
      resave: false,
      saveUninitialized: false,
      name: 'aroona.sid', // Custom name to avoid conflicts
      proxy: true,
      cookie: {
        httpOnly: true,                                        // not accessible from JS — prevents XSS token theft
        secure: isProduction,                                  // HTTPS only in prod
        sameSite: isProduction ? 'none' : 'lax',              // 'none' required for cross-domain in prod
        maxAge: 8 * 60 * 60 * 1000,                           // 8 hours
        path: '/',
      },
    }),
  );

  // CORS — allow both public frontend and admin frontend
  const corsOrigins = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim())
    : [process.env.FRONTEND_URL || 'http://localhost:3001'];

  app.enableCors({
    origin: corsOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true, // required for session cookies to be sent cross-origin
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // ── Swagger / OpenAPI ──────────────────────────────────────────────────────
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Virtual Aroona API')
    .setDescription(
      'REST API for the Virtual Aroona portfolio agent.\n\n' +
      '**Public endpoints** (`/chat`, `/handoff`, `/health`, `/voice/log-turn`) require no authentication.\n\n' +
      '**Internal endpoints** (`POST /admin/trigger-session-analysis`) require the `X-Internal-Token` header. ' +
      'Admin endpoints (`/admin/*`) require a valid session cookie obtained via `POST /admin/login`. ' +
      'Click **Authorize**, enter your admin password in the `cookie` field value as `aroona.sid=<value>`, ' +
      'or simply log in via the login endpoint first and let the browser send the cookie automatically.',
    )
    .setVersion('1.0.0')
    .setContact('Aroona Vikram', '', 'aroonavikram@gmail.com')
    .setLicense('MIT', '')
    .addTag('health', 'Service liveness check')
    .addTag('chat', 'Public RAG-powered conversation endpoint')
    .addTag('handoff', 'Human follow-up request submission')
    .addTag('voice', 'Voice turn logging (server-to-server, no auth required)')
    .addTag('admin-auth', 'Admin session authentication — log in here first')
    .addTag('admin-analytics', 'Chat session analytics and knowledge-gap reporting')
    .addTag('admin-knowledge', 'Knowledge base CRUD and file upload')
    .addTag('admin-data-sources', 'Knowledge integration connection status')
    .addTag('admin-handoffs', 'Handoff request review and status management')
    .addTag('admin-playground', 'RAG debug playground with chunk inspection')
    .addTag('admin-system-prompt', 'Chat system prompt management')
    .addTag('admin-voice-system-prompt', 'Voice system prompt management')
    .addTag('admin-voice-analytics', 'Voice session analytics and per-turn latency tracking')
    .addTag('admin-session-analytics', 'Cross-channel intent, topic, and sentiment analytics')
    .addCookieAuth(
      'aroona.sid',
      { type: 'apiKey', in: 'cookie', name: 'aroona.sid' },
      'cookie',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);

  SwaggerModule.setup('api-docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
      showRequestDuration: true,
      tryItOutEnabled: true,
    },
    customSiteTitle: 'Virtual Aroona — API Docs',
    customfavIcon: '',
  });
  // ──────────────────────────────────────────────────────────────────────────

  // Start session analytics scheduler — after listen() so Nest init hooks
  // (DbService pool creation, schema bootstrap) have already run.
  const schedulerService = app.get(SessionAnalyticsSchedulerService);

  // Graceful shutdown handlers
  process.on('SIGINT', async () => {
    console.log('Received SIGINT, shutting down gracefully...');
    await schedulerService.stopScheduler();
    await app.close();
    process.exit(0);
  });

  process.on('SIGTERM', async () => {
    console.log('Received SIGTERM, shutting down gracefully...');
    await schedulerService.stopScheduler();
    await app.close();
    process.exit(0);
  });

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`Backend running on http://localhost:${port}`);

  // Warm up the embedding model in the background AFTER the port is bound.
  // This keeps startup fast so Render's health check passes immediately.
  const embeddingService = app.get(EmbeddingService);
  embeddingService.warmUp();

  await schedulerService.startScheduler();

  if (!isProduction) {
    console.log(`Swagger UI   → http://localhost:${port}/api-docs`);
    console.log(`OpenAPI JSON → http://localhost:${port}/api-docs-json`);
  }
}
bootstrap();
