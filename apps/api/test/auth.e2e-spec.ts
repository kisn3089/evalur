import { AUTH_COOKIE_NAME, sessionUserSchema } from '@survey/shared';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb, TEST_USERS } from './helpers/db.js';
import { expectApiError, findAuthCookie, loginAs, server } from './helpers/http.js';

const tokenOf = (cookie: string) => cookie.slice(`${AUTH_COOKIE_NAME}=`.length);
const cookieOf = (token: string) => `${AUTH_COOKIE_NAME}=${token}`;
const decodeSegment = (segment: string): Record<string, unknown> =>
  z.record(z.string(), z.unknown()).parse(JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')));

describe('F-AUTH-1 로그인·로그아웃', () => {
  let app: NestExpressApplication;
  let jwt: JwtService;
  const testDb = createTestDb();

  beforeAll(async () => {
    await resetDb(testDb.db);
    app = await createTestApp();
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('로그인하면 사용자 정보와 httpOnly 인증 쿠키(JWT)를 받는다', async () => {
    const { email, password } = TEST_USERS.admin;
    const res = await request(server(app))
      .post('/auth/login')
      .send({ email: ` ${email.toUpperCase()} `, password })
      .expect(200);

    const user = sessionUserSchema.parse(res.body);
    expect(user).toMatchObject({ email, role: 'admin' });
    expect(res.body).not.toHaveProperty('passwordHash');

    const cookie = findAuthCookie(res.headers['set-cookie']);
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Secure/i);
  });

  it('JWT payload 에는 sub·ver·iat·exp 만 있고 역할·이메일은 없다 (HS256, TTL 12h)', async () => {
    const token = tokenOf(await loginAs(app, 'respondent'));
    const [header, payload] = token.split('.').slice(0, 2).map(decodeSegment);
    expect(header).toMatchObject({ alg: 'HS256', typ: 'JWT' });
    expect(Object.keys(payload ?? {}).sort()).toEqual(['exp', 'iat', 'sub', 'ver']);
    expect(payload).toMatchObject({ sub: '2', ver: 0 });
    expect(Number(payload?.exp) - Number(payload?.iat)).toBe(12 * 60 * 60);
  });

  it('비밀번호가 틀리면 401 INVALID_CREDENTIALS', async () => {
    const res = await request(server(app))
      .post('/auth/login')
      .send({ email: TEST_USERS.admin.email, password: 'wrong-password' });
    expectApiError(res, { status: 401, code: 'INVALID_CREDENTIALS' });
  });

  it('없는 계정도 같은 401 INVALID_CREDENTIALS (계정 유무를 드러내지 않음)', async () => {
    const res = await request(server(app))
      .post('/auth/login')
      .send({ email: 'nobody@test.local', password: 'whatever' });
    const body = expectApiError(res, { status: 401, code: 'INVALID_CREDENTIALS' });
    expect(body.message).toBe('이메일 또는 비밀번호가 올바르지 않습니다.');
  });

  it('형식 오류도 401 INVALID_CREDENTIALS 이고 상세 사유를 담지 않는다', async () => {
    const res = await request(server(app)).post('/auth/login').send({ email: 'not-an-email' });
    const body = expectApiError(res, { status: 401, code: 'INVALID_CREDENTIALS' });
    expect(body.details).toBeUndefined();
  });

  it('GET /auth/me 는 로그인 사용자를 돌려준다', async () => {
    const cookie = await loginAs(app, 'respondent');
    const res = await request(server(app)).get('/auth/me').set('Cookie', cookie).expect(200);
    expect(sessionUserSchema.parse(res.body)).toMatchObject({ email: TEST_USERS.respondent.email, role: 'respondent' });
  });

  it('역할은 토큰이 아니라 매 요청 DB 에서 읽는다 (변경 즉시 반영)', async () => {
    const cookie = await loginAs(app, 'respondent');
    await testDb.pool.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [TEST_USERS.respondent.email]);
    try {
      const res = await request(server(app)).get('/auth/me').set('Cookie', cookie).expect(200);
      expect(sessionUserSchema.parse(res.body).role).toBe('admin');
    } finally {
      await testDb.pool.query(`UPDATE users SET role = 'respondent' WHERE email = $1`, [TEST_USERS.respondent.email]);
    }
  });

  it('로그아웃하면 204, 쿠키가 지워지고 그 사용자의 모든 토큰이 401 (token_version 폐기)', async () => {
    const cookie = await loginAs(app, 'respondent');
    const otherDevice = await loginAs(app, 'respondent');
    const res = await request(server(app)).post('/auth/logout').set('Cookie', cookie).expect(204);
    expect(findAuthCookie(res.headers['set-cookie'])).toMatch(/Expires=Thu, 01 Jan 1970/);

    for (const c of [cookie, otherDevice]) {
      const after = await request(server(app)).get('/auth/me').set('Cookie', c);
      expectApiError(after, { status: 401, code: 'UNAUTHENTICATED' });
    }

    // 다시 로그인하면 새 버전으로 발급되어 정상 동작
    const fresh = await loginAs(app, 'respondent');
    await request(server(app)).get('/auth/me').set('Cookie', fresh).expect(200);
  });

  it('토큰 없이 로그아웃하면 401', async () => {
    const res = await request(server(app)).post('/auth/logout');
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it('만료된 토큰은 401', async () => {
    const token = await jwt.signAsync({ sub: '1', ver: 0 }, { expiresIn: -60 });
    const res = await request(server(app)).get('/auth/me').set('Cookie', cookieOf(token));
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it('다른 키로 서명한 토큰은 401', async () => {
    const token = await jwt.signAsync({ sub: '1', ver: 0 }, { secret: 'attacker-secret-attacker-secret-attacker' });
    const res = await request(server(app)).get('/auth/me').set('Cookie', cookieOf(token));
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it('alg=none 토큰은 401', async () => {
    const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: '1', ver: 0, exp: 9_999_999_999 })}.`;
    const res = await request(server(app)).get('/auth/me').set('Cookie', cookieOf(token));
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it('서명은 맞아도 payload 형태가 다르면 401', async () => {
    const token = await jwt.signAsync({ sub: 1, role: 'admin' });
    const res = await request(server(app)).get('/auth/me').set('Cookie', cookieOf(token));
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it('Authorization 헤더의 토큰은 받지 않는다 (쿠키만)', async () => {
    const token = tokenOf(await loginAs(app, 'admin'));
    const res = await request(server(app)).get('/auth/me').set('Authorization', `Bearer ${token}`);
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });
});
