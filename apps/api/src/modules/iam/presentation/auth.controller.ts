import { Body, Controller, Get, Header, HttpCode, Post, Req, Res } from '@nestjs/common';
import { OPERATIONS } from '@kf/contracts';
import type { Request, Response } from 'express';

import { ApiContract, fromContract } from '../../../shared-kernel/auth/api-contract.decorator.ts';
import { principalOf } from '../../../shared-kernel/auth/principal.ts';
import { AppError } from '../../../shared-kernel/errors/app-error.ts';
import { InvitationService } from '../application/invitation.service.ts';
import { LoginService } from '../application/login.service.ts';
import { MeService } from '../application/me.service.ts';
import { PasswordResetService } from '../application/password-reset.service.ts';
import { SecondFactorService, type SignIn } from '../application/second-factor.service.ts';
import { SessionService, type SessionTokens } from '../application/session.service.ts';
import { TokenService } from '../application/token.service.ts';
import { ROLE_SCOPE } from '../domain/session-policy.ts';
import {
  InvitationAcceptDto,
  LoginDto,
  MfaEnrollDto,
  MfaVerifyDto,
  PasswordForgotDto,
  PasswordResetDto,
} from './auth.dto.ts';
import { deviceOf } from './device.ts';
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

interface ChallengeBody {
  readonly data: {
    readonly mfa_token: string;
    readonly mfa_step: 'enroll' | 'verify';
    readonly expires_in: number;
  };
}

function respondToPassword(res: Response, result: SignIn): TokenBody | ChallengeBody {
  if (!('mfaToken' in result)) return respond(res, result);
  res.setHeader('Cache-Control', 'no-store');
  return {
    data: { mfa_token: result.mfaToken, mfa_step: result.step, expires_in: result.expiresIn },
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
    private readonly invitations: InvitationService,
    private readonly logins: LoginService,
    private readonly profiles: MeService,
    private readonly resets: PasswordResetService,
    private readonly secondFactor: SecondFactorService,
    private readonly sessions: SessionService,
    private readonly tokens: TokenService,
  ) {}

  @Post('login')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'authLogin'))
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenBody | ChallengeBody> {
    return respondToPassword(res, await this.logins.login(body, deviceOf(req)));
  }

  @Post('mfa/enroll')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @ApiContract(fromContract(OPERATIONS, 'authMfaEnroll'))
  async enroll(@Body() body: MfaEnrollDto) {
    const { secret, otpauthUrl } = await this.secondFactor.enroll(body.mfa_token);
    return { data: { secret, otpauth_url: otpauthUrl } };
  }

  @Post('mfa/verify')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'authMfaVerify'))
  async verify(
    @Body() body: MfaVerifyDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { session, recoveryCodes } = await this.secondFactor.verify(
      body.mfa_token,
      body.code,
      deviceOf(req),
    );
    const { data } = respond(res, session);
    return { data: { ...data, ...(recoveryCodes && { recovery_codes: recoveryCodes }) } };
  }

  @Post('invitations/accept')
  @HttpCode(200)
  @ApiContract(fromContract(OPERATIONS, 'authInvitationsAccept'))
  async accept(
    @Body() body: InvitationAcceptDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenBody | ChallengeBody> {
    const { token, password, display_name: name } = body;
    const result = await this.invitations.accept(token, password, name, deviceOf(req));
    return respondToPassword(res, result);
  }

  @Post('password/forgot')
  @HttpCode(202)
  @ApiContract(fromContract(OPERATIONS, 'authPasswordForgot'))
  forgot(@Body() body: PasswordForgotDto): void {
    this.resets.request(body.email);
  }

  @Post('password/reset')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'authPasswordReset'))
  async reset(
    @Body() body: PasswordResetDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.resets.complete(body.token, body.password);
    clearSessionCookies(res);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiContract(fromContract(OPERATIONS, 'authLogout'))
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.sessions.logout(principalOf(req));
    clearSessionCookies(res);
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  @ApiContract(fromContract(OPERATIONS, 'authMe'))
  async me(@Req() req: Request) {
    const account = await this.profiles.me(principalOf(req));
    const { tenant } = account;
    return {
      data: {
        id: account.id,
        email: account.email,
        display_name: account.fullName,
        tenant_id: account.tenantId,
        tenant: tenant && {
          id: tenant.id,
          slug: tenant.slug,
          name: { ar: tenant.nameAr, en: tenant.nameEn },
        },
        roles: account.grants.map((grant) => ({
          role: grant.role,
          scope: ROLE_SCOPE[grant.role],
          branch_id: grant.branchId,
          classroom_id: grant.classroomId,
        })),
      },
    };
  }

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
