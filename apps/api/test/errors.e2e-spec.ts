import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

describe('에러 응답 형식 (SPEC 4장)', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();

  beforeAll(async () => {
    await resetDb(testDb.db);
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('없는 라우트는 한국어 메시지의 404 NOT_FOUND (프레임워크 영어 문구를 노출하지 않음)', async () => {
    const cookie = await loginAs(app, 'admin');
    const res = await request(server(app)).get('/no-such-route').set('Cookie', cookie);
    const body = expectApiError(res, { status: 404, code: 'NOT_FOUND' });
    expect(body.message).not.toMatch(/Cannot/);
    expect(body.path).toBe('/no-such-route');
  });

  it('JSON 형식이 깨진 본문은 400 VALIDATION_FAILED', async () => {
    const res = await request(server(app))
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    const body = expectApiError(res, { status: 400, code: 'VALIDATION_FAILED' });
    expect(body.message).toBe('요청 본문의 JSON 형식이 올바르지 않습니다.');
  });

  it('100kb 를 넘는 본문은 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await request(server(app))
      .post('/auth/login')
      .send({ email: 'a@test.local', password: 'x'.repeat(120 * 1024) });
    expectApiError(res, { status: 413, code: 'PAYLOAD_TOO_LARGE' });
  });

  it('helmet 보안 헤더가 붙고 x-powered-by 는 없다', async () => {
    const res = await request(server(app)).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
