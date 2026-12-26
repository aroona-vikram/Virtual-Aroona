import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { IsNotEmpty, IsString } from 'class-validator';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBody,
  ApiProperty,
} from '@nestjs/swagger';
import type { Request } from 'express';

export class LoginDto {
  @ApiProperty({
    description: 'Admin password configured in the ADMIN_PASSWORD environment variable.',
    example: 'my-secure-password',
  })
  @IsString()
  @IsNotEmpty()
  password: string;
}

@ApiTags('admin-auth')
@Controller('admin')
export class AdminAuthController {
  constructor(private readonly config: ConfigService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Admin login',
    description:
      'Authenticates the admin user and sets an `aroona.sid` session cookie. ' +
      'All subsequent requests to `/admin/*` protected endpoints must include this cookie. ' +
      'The cookie is `httpOnly` and `secure` in production.',
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: 200,
    description: 'Login successful. Session cookie `aroona.sid` is set in the response.',
    schema: { example: { ok: true } },
  })
  @ApiResponse({ status: 401, description: 'Invalid password.' })
  async login(@Body() body: LoginDto, @Req() req: Request): Promise<{ ok: boolean }> {
    const adminPassword = this.config.getOrThrow<string>('ADMIN_PASSWORD');
    // Compare SHA-256 digests with timingSafeEqual: hashing both sides first
    // hides the secret's length and avoids leaking match timing.
    const supplied = createHash('sha256').update(body.password).digest();
    const expected = createHash('sha256').update(adminPassword).digest();
    if (!timingSafeEqual(supplied, expected)) {
      throw new UnauthorizedException('Invalid password');
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const session = (req as any).session as any;
    session.adminAuthenticated = true;

    await new Promise<void>((resolve, reject) => {
      session.save((err: Error) => {
        if (err) reject(err);
        else resolve();
      });
    });

    return { ok: true };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Admin logout',
    description: 'Destroys the current admin session and clears the session cookie.',
  })
  @ApiResponse({ status: 200, description: 'Logged out successfully.', schema: { example: { ok: true } } })
  logout(@Req() req: Request): { ok: boolean } {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (req as any).session.destroy(() => {/* fire and forget */});
    return { ok: true };
  }
}
