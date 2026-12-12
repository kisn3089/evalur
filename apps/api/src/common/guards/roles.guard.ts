import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@survey/shared';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import { AppException } from '../errors/app.exception.js';
import type { AppRequest } from '../http/app-request.js';

/** 전역 Guard ②: @Roles() 가 있으면 req.user.role 이 포함되는지 확인한다. 역할은 매 요청 DB 에서 읽은 값. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;

    const user = context.switchToHttp().getRequest<AppRequest>().user;
    if (!user) throw new AppException('UNAUTHENTICATED');
    if (!roles.includes(user.role)) throw new AppException('FORBIDDEN');
    return true;
  }
}
