import { adminSurveyPageSchema, AUTH_COOKIE_NAME } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

/** 관리자 전용 라우트. Phase 가 진행되며 라우트가 추가되면 여기에도 추가한다. */
const ADMIN_ONLY = [
  { method: 'get', path: '/admin/surveys' },
  { method: 'post', path: '/admin/surveys' },
  { method: 'get', path: '/admin/surveys/1' },
  { method: 'patch', path: '/admin/surveys/1' },
  { method: 'put', path: '/admin/surveys/1/questions' },
  { method: 'get', path: '/admin/surveys/1/stats' },
  { method: 'get', path: '/admin/questions/1/text-answers' },
  { method: 'get', path: '/admin/surveys/1/summaries' },
  { method: 'post', path: '/admin/questions/1/summary' },
  { method: 'get', path: '/admin/settings/llm' },
  { method: 'put', path: '/admin/settings/llm' },
] as const;

const PROTECTED = [
  { method: 'get', path: '/auth/me' },
  { method: 'post', path: '/auth/logout' },
  { method: 'get', path: '/surveys' },
  { method: 'get', path: '/surveys/1' },
  { method: 'post', path: '/surveys/1/responses' },
  ...ADMIN_ONLY,
] as const;

describe('F-AUTH-2 서버 측 권한 분리', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();
  let adminCookie: string;
  let respondentCookie: string;

  beforeAll(async () => {
    await resetDb(testDb.db);
    app = await createTestApp();
    adminCookie = await loginAs(app, 'admin');
    respondentCookie = await loginAs(app, 'respondent');
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('/health 는 로그인 없이 열린다 (@Public)', async () => {
    await request(server(app)).get('/health').expect(200, { status: 'ok' });
  });

  it.each(PROTECTED)('비로그인 $method $path → 401 UNAUTHENTICATED', async ({ method, path }) => {
    const res = await request(server(app))[method](path);
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it.each(PROTECTED)('위조한 쿠키 $method $path → 401', async ({ method, path }) => {
    const res = await request(server(app))[method](path).set('Cookie', `${AUTH_COOKIE_NAME}=forged-token`);
    expectApiError(res, { status: 401, code: 'UNAUTHENTICATED' });
  });

  it.each(ADMIN_ONLY)('respondent $method $path → 403 FORBIDDEN', async ({ method, path }) => {
    const res = await request(server(app))[method](path).set('Cookie', respondentCookie);
    expectApiError(res, { status: 403, code: 'FORBIDDEN' });
  });

  it('admin 은 GET /admin/surveys 를 쓸 수 있다', async () => {
    const res = await request(server(app)).get('/admin/surveys').set('Cookie', adminCookie).expect(200);
    expect(adminSurveyPageSchema.parse(res.body).items).toEqual([]);
  });

  it('역할이 바뀌면 다음 요청부터 바로 반영된다 (역할을 매 요청 DB 에서 읽음)', async () => {
    const cookie = await loginAs(app, 'admin');
    await testDb.pool.query(`UPDATE users SET role = 'respondent' WHERE email = 'admin@test.local'`);
    const res = await request(server(app)).get('/admin/surveys').set('Cookie', cookie);
    expectApiError(res, { status: 403, code: 'FORBIDDEN' });
    await testDb.pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@test.local'`);
  });
});
