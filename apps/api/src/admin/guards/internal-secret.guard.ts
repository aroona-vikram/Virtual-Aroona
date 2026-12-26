import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

/**
 * Guards internal server-to-server endpoints (e.g. POST /admin/trigger-session-analysis)
 * using a shared secret passed in the X-Internal-Token header.
 *
 * Set INTERNAL_API_SECRET in the backend environment.
 * Server-to-server callers (the Pipecat voice service) read the same variable
 * from their own environment and send it as the X-Internal-Token header.
 * Browser clients never hold this secret — session analysis for chat sessions
 * runs via the backend's scheduler instead.
 *
 * If INTERNAL_API_SECRET is not configured the guard blocks the request —
 * better to fail closed than to silently allow unauthenticated access.
 */
@Injectable()
export class InternalSecretGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.config.get<string>('INTERNAL_API_SECRET');

    if (!secret) {
      throw new UnauthorizedException(
        'INTERNAL_API_SECRET is not configured on this server.',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const token = request.headers['x-internal-token'];

    if (token !== secret) {
      throw new UnauthorizedException('Invalid internal token.');
    }

    return true;
  }
}
