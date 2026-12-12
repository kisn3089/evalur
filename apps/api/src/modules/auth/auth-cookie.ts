import { AUTH_COOKIE_NAME } from '@survey/shared';
import type { CookieOptions, Request, Response } from 'express';
import type { AppEnv } from '../../config/env.js';

const baseOptions = (env: AppEnv): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  secure: env.COOKIE_SECURE,
});

export function setAuthCookie(res: Response, env: AppEnv, token: string, maxAgeMs: number) {
  res.cookie(AUTH_COOKIE_NAME, token, { ...baseOptions(env), maxAge: maxAgeMs });
}

export function clearAuthCookie(res: Response, env: AppEnv) {
  res.clearCookie(AUTH_COOKIE_NAME, baseOptions(env));
}

/** passport-jwt 추출기. 브라우저는 쿠키로만 인증하므로 Authorization 헤더는 보지 않는다. */
export function extractTokenFromCookie(req: Request): string | null {
  const token: unknown = req.cookies?.[AUTH_COOKIE_NAME];
  return typeof token === 'string' && token.length > 0 ? token : null;
}
