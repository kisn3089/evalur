import { llmSettingsViewSchema } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { FakeLlmProvider } from './helpers/fake-llm.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

describe('F-SUM-3 LLM Provider 우선순위 설정 (/admin/settings/llm)', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();
  let admin: string;

  beforeAll(async () => {
    // ChatGPT 키만 등록된 상황
    app = await createTestApp({
      llmProviders: [new FakeLlmProvider('claude', false), new FakeLlmProvider('openai', true)],
    });
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    admin = await loginAs(app, 'admin');
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('저장한 적이 없으면 기본 순서 Claude → ChatGPT, 실제 후보는 키가 있는 ChatGPT 만', async () => {
    const view = llmSettingsViewSchema.parse(
      (await request(server(app)).get('/admin/settings/llm').set('Cookie', admin).expect(200)).body,
    );
    expect(view.providerOrder).toEqual(['claude', 'openai']);
    expect(view.providers.map((p) => [p.provider, p.isConfigured])).toEqual([
      ['claude', false],
      ['openai', true],
    ]);
    expect(view.activeOrder).toEqual(['openai']);
    expect(view.updatedAt).toBeNull();
  });

  it('순서를 바꿔 저장하면 이후 조회에도 유지된다', async () => {
    await request(server(app))
      .put('/admin/settings/llm')
      .set('Cookie', admin)
      .send({ providerOrder: ['openai', 'claude'] })
      .expect(200);
    const view = llmSettingsViewSchema.parse(
      (await request(server(app)).get('/admin/settings/llm').set('Cookie', admin).expect(200)).body,
    );
    expect(view.providerOrder).toEqual(['openai', 'claude']);
    expect(view.updatedAt).not.toBeNull();
  });

  it.each([[['claude', 'claude']], [['claude']], [['claude', 'gemini']]])('순열이 아니면 400 (%j)', async (order) => {
    const res = await request(server(app)).put('/admin/settings/llm').set('Cookie', admin).send({ providerOrder: order });
    expectApiError(res, { status: 400, code: 'VALIDATION_FAILED' });
  });

  it('DB 값이 깨져 있으면 기본 순서로 동작한다', async () => {
    await testDb.pool.query(`INSERT INTO app_settings (key, value) VALUES ('llm.providerOrder', '"broken"')`);
    const res = await request(server(app)).get('/admin/settings/llm').set('Cookie', admin).expect(200);
    expect(res.body.providerOrder).toEqual(['claude', 'openai']);
  });

  it('응답자는 조회·변경 모두 403', async () => {
    const respondent = await loginAs(app, 'respondent');
    expectApiError(await request(server(app)).get('/admin/settings/llm').set('Cookie', respondent), {
      status: 403,
      code: 'FORBIDDEN',
    });
    expectApiError(
      await request(server(app))
        .put('/admin/settings/llm')
        .set('Cookie', respondent)
        .send({ providerOrder: ['openai', 'claude'] }),
      { status: 403, code: 'FORBIDDEN' },
    );
  });
});
