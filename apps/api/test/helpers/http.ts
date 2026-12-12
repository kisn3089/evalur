import { apiErrorSchema, AUTH_COOKIE_NAME, type ErrorCode } from '@survey/shared';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { expect } from 'vitest';
import { TEST_USERS, type TestRole } from './db.js';

type HttpServer = Parameters<typeof request>[0];
export const server = (app: INestApplication): HttpServer => app.getHttpServer();

/** Set-Cookie 헤더에서 인증 쿠키 한 줄("evalur_token=<JWT>; Path=/; HttpOnly…")을 찾는다. */
export function findAuthCookie(setCookie: string | string[] | undefined): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.find((c) => c.startsWith(`${AUTH_COOKIE_NAME}=`));
}

/** 테스트 계정으로 로그인하고 요청에 붙일 Cookie 헤더 값을 돌려준다. */
export async function loginAs(app: INestApplication, role: TestRole): Promise<string> {
  const { email, password } = TEST_USERS[role];
  const res = await request(server(app)).post('/auth/login').send({ email, password }).expect(200);
  const cookie = findAuthCookie(res.headers['set-cookie']);
  if (!cookie) throw new Error('인증 쿠키가 발급되지 않았습니다');
  return cookie.split(';')[0] ?? '';
}

/** 에러 응답이 apiErrorSchema 를 지키고 status·code 가 기대값인지 검증한다. */
export function expectApiError(res: request.Response, expected: { status: number; code: ErrorCode }) {
  expect(res.status).toBe(expected.status);
  const body = apiErrorSchema.parse(res.body);
  expect(body.code).toBe(expected.code);
  expect(body.status).toBe(expected.status);
  return body;
}
