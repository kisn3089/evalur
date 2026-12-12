import { Inject, Injectable } from '@nestjs/common';
import type { LoginRequest, SessionUser } from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { AuthTokenService } from './auth-token.service.js';
import { AuthRepository } from './auth.repository.js';
import { verifyPassword } from './password.js';

@Injectable()
export class AuthService {
  constructor(
    @Inject(AuthRepository) private readonly repo: AuthRepository,
    @Inject(AuthTokenService) private readonly tokens: AuthTokenService,
  ) {}

  /** 계정 없음과 비밀번호 불일치를 구분하지 않는다 (둘 다 INVALID_CREDENTIALS, 비교 시간도 동일). */
  async login(input: LoginRequest): Promise<{ user: SessionUser; token: string }> {
    const found = await this.repo.findUserByEmail(input.email);
    const ok = await verifyPassword(input.password, found?.passwordHash ?? null);
    if (!found || !ok) throw new AppException('INVALID_CREDENTIALS');

    const { passwordHash: _omit, tokenVersion, ...user } = found;
    const token = await this.tokens.issue(user.id, tokenVersion);
    return { user, token };
  }

  logout(userId: number): Promise<void> {
    return this.repo.bumpTokenVersion(userId);
  }
}
