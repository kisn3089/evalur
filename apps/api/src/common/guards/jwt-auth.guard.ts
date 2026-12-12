import { type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { AppException } from '../errors/app.exception.js';

/**
 * 전역 Guard ①: 인증 쿠키의 JWT → Passport JwtStrategy → req.user.
 * @Public() 이 없는 모든 라우트에 적용되므로 Guard 를 빠뜨려도 기본으로 막힌다.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {
    super();
  }

  override canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }

  /**
   * 토큰 없음·만료·위조·폐기는 모두 401 UNAUTHENTICATED (Passport 기본 UnauthorizedException 대신 공통 에러 형식).
   * validate 안의 DB 오류 같은 실제 예외는 그대로 던져 500 으로 남긴다.
   */
  override handleRequest<TUser>(err: unknown, user: TUser | false): TUser {
    if (err instanceof Error) throw err;
    if (err || !user) throw new AppException('UNAUTHENTICATED');
    return user;
  }
}
