import { adminSurveyDetailSchema, questionSummarySchema, summaryListSchema } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { answers, responses, users } from '../src/db/schema.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { FakeLlmProvider } from './helpers/fake-llm.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

describe('F-SUM 주관식 요약 (Provider 우선순위·fallback)', () => {
  const testDb = createTestDb();
  const claude = new FakeLlmProvider('claude', true);
  const openai = new FakeLlmProvider('openai', true);
  let app: NestExpressApplication;
  let admin: string;
  let surveyId: number;
  let textQuestionId: number;
  let scaleQuestionId: number;

  const api = () => request(server(app));
  const summarize = (questionId = textQuestionId) =>
    api().post(`/admin/questions/${questionId}/summary`).set('Cookie', admin);

  /** 응답자 계정을 하나 더 만들어 주관식 응답 1건을 넣는다 */
  let extraUsers = 0;
  const addTextAnswer = async (text: string) => {
    extraUsers += 1;
    const [user] = await testDb.db
      .insert(users)
      .values({ email: `extra${extraUsers}@test.local`, name: 'extra', role: 'respondent', passwordHash: await hashPassword('x') })
      .returning();
    const [response] = await testDb.db.insert(responses).values({ surveyId, userId: user?.id ?? 0 }).returning();
    await testDb.db.insert(answers).values({ responseId: response?.id ?? 0, questionId: textQuestionId, textValue: text });
  };

  beforeAll(async () => {
    app = await createTestApp({ llmProviders: [claude, openai] });
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    claude.reset(true);
    openai.reset(true);
    admin = await loginAs(app, 'admin');
    const survey = adminSurveyDetailSchema.parse(
      (
        await api()
          .post('/admin/surveys')
          .set('Cookie', admin)
          .send({
            title: '요약 테스트',
            questions: [
              { type: 'text', title: '개선할 점', required: false },
              { type: 'scale', title: '만족도', required: false },
            ],
          })
          .expect(201)
      ).body,
    );
    surveyId = survey.id;
    textQuestionId = survey.questions[0]?.id ?? 0;
    scaleQuestionId = survey.questions[1]?.id ?? 0;
    await addTextAnswer('실습이 더 있었으면 좋겠어요');
    await addTextAnswer('자료를 미리 받고 싶어요');
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('기본 순서에서는 Claude 로 요약하고 Provider·모델·응답 수를 저장한다', async () => {
    const summary = questionSummarySchema.parse((await summarize().expect(200)).body);
    expect(summary).toMatchObject({ provider: 'claude', model: 'claude-test-model', summary: 'claude 요약', answerCount: 2, isStale: false });
    expect(openai.calls).toHaveLength(0);
    expect(claude.calls[0]?.user).toContain('<answer>실습이 더 있었으면 좋겠어요</answer>');
  });

  it('ChatGPT 키만 있으면 Claude 는 호출하지 않고 오류 없이 ChatGPT 로 저장한다', async () => {
    claude.reset(false, { error: '호출되면 안 됨' });
    const summary = questionSummarySchema.parse((await summarize().expect(200)).body);
    expect(summary.provider).toBe('openai');
    expect(claude.calls).toHaveLength(0);

    const list = summaryListSchema.parse((await api().get(`/admin/surveys/${surveyId}/summaries`).set('Cookie', admin).expect(200)).body);
    expect(list).toMatchObject({ llmEnabled: true, activeOrder: ['openai'] });
  });

  it('1순위(Claude)가 실패하면 2순위(ChatGPT)의 결과를 저장한다', async () => {
    claude.reset(true, { error: '529 overloaded' });
    const summary = questionSummarySchema.parse((await summarize().expect(200)).body);
    expect(summary.provider).toBe('openai');
    expect(claude.calls).toHaveLength(1);
  });

  it('관리자가 순서를 ChatGPT 우선으로 바꾸면 ChatGPT 를 먼저 쓴다', async () => {
    await api().put('/admin/settings/llm').set('Cookie', admin).send({ providerOrder: ['openai', 'claude'] }).expect(200);
    expect(questionSummarySchema.parse((await summarize().expect(200)).body).provider).toBe('openai');
    expect(claude.calls).toHaveLength(0);
  });

  it('모든 Provider 가 실패하면 502 LLM_FAILED, 기존 요약은 그대로', async () => {
    await summarize().expect(200);
    claude.reset(true, { error: 'down' });
    openai.reset(true, { error: 'down' });
    expectApiError(await summarize(), { status: 502, code: 'LLM_FAILED' });

    const list = summaryListSchema.parse((await api().get(`/admin/surveys/${surveyId}/summaries`).set('Cookie', admin)).body);
    expect(list.items[0]?.summary).toBe('claude 요약');
  });

  it('키가 하나도 없으면 목록은 200(llmEnabled=false), 생성은 503 LLM_DISABLED', async () => {
    claude.reset(false);
    openai.reset(false);
    const list = summaryListSchema.parse((await api().get(`/admin/surveys/${surveyId}/summaries`).set('Cookie', admin).expect(200)).body);
    expect(list).toEqual({ llmEnabled: false, activeOrder: [], items: [] });
    expectApiError(await summarize(), { status: 503, code: 'LLM_DISABLED' });
  });

  it('새 응답이 생기면 isStale, 다시 요약하면 해소', async () => {
    await summarize().expect(200);
    await addTextAnswer('강사님 설명이 좋았습니다');
    const stale = summaryListSchema.parse((await api().get(`/admin/surveys/${surveyId}/summaries`).set('Cookie', admin)).body);
    expect(stale.items[0]).toMatchObject({ answerCount: 2, currentAnswerCount: 3, isStale: true });

    const fresh = questionSummarySchema.parse((await summarize().expect(200)).body);
    expect(fresh).toMatchObject({ answerCount: 3, isStale: false });
  });

  it('주관식이 아니면 400, 없는 문항·설문은 404, 응답자는 403', async () => {
    expectApiError(await summarize(scaleQuestionId), { status: 400, code: 'VALIDATION_FAILED' });
    expectApiError(await summarize(999_999), { status: 404, code: 'NOT_FOUND' });
    expectApiError(await api().get('/admin/surveys/999999/summaries').set('Cookie', admin), { status: 404, code: 'NOT_FOUND' });
    const respondent = await loginAs(app, 'respondent');
    expectApiError(await api().post(`/admin/questions/${textQuestionId}/summary`).set('Cookie', respondent), {
      status: 403,
      code: 'FORBIDDEN',
    });
  });
});

describe('F-SUM-2 실제 Provider 구성에서 키가 모두 비어 있을 때', () => {
  const testDb = createTestDb();
  let app: NestExpressApplication;

  beforeAll(async () => {
    await resetDb(testDb.db);
    app = await createTestApp(); // 가짜 없이 ClaudeProvider·OpenAiProvider, 키는 vitest env 에서 빈 값
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('설정 화면은 두 Provider 모두 키 없음, 실제 후보 없음', async () => {
    const admin = await loginAs(app, 'admin');
    const res = await request(server(app)).get('/admin/settings/llm').set('Cookie', admin).expect(200);
    expect(res.body.providers.map((p: { isConfigured: boolean }) => p.isConfigured)).toEqual([false, false]);
    expect(res.body.activeOrder).toEqual([]);
  });
});
