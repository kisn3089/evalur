import { Body, Controller, Get, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { type LoginRequest, loginRequestSchema, type SessionUser, sessionUserSchema } from '@survey/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { APP_ENV } from '../../config/config.module.js';
import type { AppEnv } from '../../config/env.js';
import { clearAuthCookie, setAuthCookie } from './auth-cookie.js';
import { AuthTokenService } from './auth-token.service.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthTokenService) private readonly tokens: AuthTokenService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** 형식 오류도 INVALID_CREDENTIALS(401) — 상세 사유가 계정 추측의 단서가 되지 않게 한다. */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema, { onError: 'INVALID_CREDENTIALS' })) body: LoginRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { user, token } = await this.auth.login(body);
    setAuthCookie(res, this.env, token, this.tokens.ttlMs);
    return sessionUserSchema.parse(user);
  }

  /** 유효한 토큰이 있어야 한다(만료·폐기된 토큰이면 401 — web 은 그대로 /login 으로 보낸다). */
  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentUser() user: SessionUser, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(user.id);
    clearAuthCookie(res, this.env);
  }

  @Get('me')
  me(@CurrentUser() user: SessionUser): SessionUser {
    return sessionUserSchema.parse(user);
  }
}
