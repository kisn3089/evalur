import { z } from 'zod';

/**
 * api 내부 전용 JWT payload. 서명이 맞아도 형태는 다시 확인한다.
 * sub 는 RFC 7519 에 따라 문자열(사용자 ID), ver 는 users.token_version.
 * 이메일·역할은 넣지 않는다 — 역할은 매 요청 DB 에서 읽어 변경을 바로 반영한다.
 */
export const jwtPayloadSchema = z.object({
  sub: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number),
  ver: z.number().int().nonnegative(),
});

export type JwtClaims = { sub: string; ver: number };
