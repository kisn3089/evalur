import type { SessionUser } from '@survey/shared';
import type { Request } from 'express';

/** JwtAuthGuard(Passport) 가 인증에 성공하면 user 를 채운다. */
export type AppRequest = Request & { user?: SessionUser };
