import { SetMetadata } from '@nestjs/common';
import type { Role } from '@survey/shared';

export const ROLES_KEY = 'roles';

/** 허용할 역할. 클래스와 메서드 모두에 붙일 수 있고 메서드 쪽이 우선한다. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
