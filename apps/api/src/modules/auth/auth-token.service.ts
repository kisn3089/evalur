import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { APP_ENV } from '../../config/config.module.js';
import type { AppEnv } from '../../config/env.js';
import type { JwtClaims } from './jwt-payload.js';

/** JWT 발급. 서명 키·알고리즘·만료는 AuthModule 의 JwtModule 설정을 따른다. */
@Injectable()
export class AuthTokenService {
  constructor(
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /** 쿠키 Max-Age 를 토큰 exp 와 맞춘다. */
  get ttlMs(): number {
    return this.env.JWT_TTL_HOURS * 60 * 60 * 1000;
  }

  issue(userId: number, tokenVersion: number): Promise<string> {
    const claims: JwtClaims = { sub: String(userId), ver: tokenVersion };
    return this.jwt.signAsync(claims);
  }
}
