import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** 전역 JwtAuthGuard 를 통과시킨다. 붙이지 않은 라우트는 모두 로그인이 필요하다. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
