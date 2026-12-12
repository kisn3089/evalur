import { Inject, Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { SessionUser } from '@survey/shared';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { APP_ENV } from '../../config/config.module.js';
import type { AppEnv } from '../../config/env.js';
import { JWT_ALGORITHM } from './auth.constants.js';
import { extractTokenFromCookie } from './auth-cookie.js';
import { AuthRepository } from './auth.repository.js';
import { jwtPayloadSchema } from './jwt-payload.js';

/**
 * Passport 'jwt' 전략. 서명·exp·알고리즘은 passport-jwt 가 확인하고,
 * validate 에서 users.token_version 과 대조해 로그아웃으로 폐기된 토큰을 걸러낸다.
 * false 를 돌려주면 JwtAuthGuard.handleRequest 가 401 UNAUTHENTICATED 로 바꾼다.
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(APP_ENV) env: AppEnv,
    @Inject(AuthRepository) private readonly repo: AuthRepository,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([extractTokenFromCookie]),
      secretOrKey: env.JWT_SECRET,
      // 서명 알고리즘을 고정해 alg 혼동(none, RS↔HS) 공격을 막는다
      algorithms: [JWT_ALGORITHM],
      ignoreExpiration: false,
    });
  }

  async validate(payload: unknown): Promise<SessionUser | false> {
    const claims = jwtPayloadSchema.safeParse(payload);
    if (!claims.success) return false;
    return (await this.repo.findTokenUser(claims.data.sub, claims.data.ver)) ?? false;
  }
}
