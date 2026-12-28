import { Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { SessionService, type SessionTokens } from '../application/session.service.ts';
import { TokenService } from '../application/token.service.ts';
import {
  clearSessionCookies,
  csrfMatches,
  readRefreshCookie,
  setSessionCookies,
} from './session-cookies.ts';

interface TokenBody {
  readonly data: {
    readonly access_token: string;
    readonly token_type: 'Bearer';
    readonly expires_in: number;
  };
}

/** The refresh token goes into the cookie and never into the body. */
function respond(res: Response, session: SessionTokens): TokenBody {
  setSessionCookies(res, session);
  res.setHeader('Cache-Control', 'no-store');
  return {
    data: {
      access_token: session.accessToken,
      token_type: 'Bearer',
      expires_in: session.expiresIn,
    },
  };
}

/** After these the cookie is worthless, so the browser should drop it. */
const SESSION_IS_OVER = new Set([
  'AUTH_TOKEN_INVALID',
  'AUTH_TOKEN_EXPIRED',
  'AUTH_TOKEN_REUSED',
  'AUTH_SESSION_REVOKED',
]);

@Controller('auth')
export class AuthController {
  constructor(
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
  ) {}

  @Post('refresh')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'authRefresh'))
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenBody> {
    const token = readRefreshCookie(req);
    if (!token) throw new AppError('AUTH_REQUIRED');
    try {
      const result = await this.tokens.verify('refresh', token);
      if (!result.ok)
        throw new AppError(
          result.reason === 'expired' ? 'AUTH_TOKEN_EXPIRED' : 'AUTH_TOKEN_INVALID',
        );
      if (!csrfMatches(req, result.claims.jti)) throw new AppError('PERMISSION_DENIED');
      return respond(res, await this.sessions.rotate(token, result.claims));
    } catch (error) {
      if (error instanceof AppError && SESSION_IS_OVER.has(error.code)) clearSessionCookies(res);
      throw error;
    }
  }
}
