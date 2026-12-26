import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';

/**
 * Guards all /admin/* routes (except /admin/login) by checking for an
 * authenticated session set by AdminAuthController.login().
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session = (request as any).session as { adminAuthenticated?: boolean };

    if (session?.adminAuthenticated === true) {
      return true;
    }

    throw new UnauthorizedException('Admin authentication required');
  }
}
