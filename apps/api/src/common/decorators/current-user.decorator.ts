import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { SessionUser } from '@survey/shared';
import { AppException } from '../errors/app.exception.js';
import type { AppRequest } from '../http/app-request.js';

/** JwtAuthGuard 가 채운 로그인 사용자. user_id 는 항상 여기서 가져온다(요청 body 로 받지 않음). */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): SessionUser => {
  const user = ctx.switchToHttp().getRequest<AppRequest>().user;
  if (!user) throw new AppException('UNAUTHENTICATED');
  return user;
});
