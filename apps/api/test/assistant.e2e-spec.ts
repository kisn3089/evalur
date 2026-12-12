import {
  type AdminSurveyDetail,
  adminSurveyDetailSchema,
  type AssistantPlanView,
  type AssistantMessageRequestInput,
  type AssistantStreamEvent,
  assistantStreamEventSchema,
  type EditOperation,
  type EditPlan,
} from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { responses, users } from '../src/db/schema.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { FakeLlmProvider } from './helpers/fake-llm.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

/** SSE 본문을 이벤트 목록으로. 이벤트마다 shared 스키마로 검증한다 */
function parseSse(body: string): AssistantStreamEvent[] {
  return body
    .split('\n\n')
    .flatMap((block) => block.split('\n').filter((line) => line.startsWith('data: ')))
    .map((line) => assistantStreamEventSchema.parse(JSON.parse(line.slice('data: '.length))));
}

const textOf = (events: readonly AssistantStreamEvent[]) =>
  events.flatMap((e) => (e.type === 'text-delta' ? [e.delta] : [])).join('');

const output = (plan: EditPlan, reply: string) => `<plan>${JSON.stringify(plan)}</plan>\n<reply>${reply}</reply>`;

/** 문자열을 n 글자씩 잘라 청크로 (태그가 청크 경계에서 잘리는 상황) */
const chunked = (text: string, size: number) => Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));

describe('F-AST 편집 어시스턴트 스트림 (8-①)', () => {
  const testDb = createTestDb();
  const claude = new FakeLlmProvider('claude', true);
  const openai = new FakeLlmProvider('openai', true);
  let app: NestExpressApplication;
  let admin: string;
  let surveyId: number;
  let survey: AdminSurveyDetail;

  const api = () => request(server(app));
  /** SSE 를 끝까지 받아 문자열로 */
  const send = (body: AssistantMessageRequestInput, cookie = admin) =>
    api()
      .post('/admin/assistant/messages')
      .set('Cookie', cookie)
      .send(body)
      .buffer(true)
      .parse((res, callback) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          data += chunk;
        });
        res.on('end', () => callback(null, data));
      });
  /** 스트림을 열기 전에 끝나는 오류 응답(JSON)용 */
  const sendJson = (body: AssistantMessageRequestInput) => api().post('/admin/assistant/messages').set('Cookie', admin).send(body);
  const events = async (body: AssistantMessageRequestInput) => {
    const res = await send(body);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    expect(res.headers['cache-control']).toContain('no-transform');
    return parseSse(String(res.body));
  };


  /** 응답 1건을 직접 넣어 설문을 잠근다 (isLocked = responseCount > 0) */
  const lockSurvey = async () => {
    const [user] = await testDb.db
      .insert(users)
      .values({ email: 'locker@test.local', name: 'locker', role: 'respondent', passwordHash: await hashPassword('x') })
      .returning();
    await testDb.db.insert(responses).values({ surveyId, userId: user?.id ?? 0 });
  };
  const resultOf = (list: readonly AssistantStreamEvent[]) => list.find((e) => e.type === 'result');
  const planOf = (list: readonly AssistantStreamEvent[]): AssistantPlanView => {
    const result = resultOf(list);
    if (result?.type !== 'result' || !result.plan) throw new Error('result.plan 이 없습니다');
    return result.plan;
  };
  const apply = (body: { surveyId: number; baseUpdatedAt: string; operations: AssistantPlanView['operations'] }, cookie = admin) =>
    api().post('/admin/assistant/apply').set('Cookie', cookie).send(body);

  beforeAll(async () => {
    app = await createTestApp({ llmProviders: [claude, openai] });
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    claude.reset(true);
    openai.reset(true);
    admin = await loginAs(app, 'admin');
    survey = adminSurveyDetailSchema.parse(
      (
        await api()
          .post('/admin/surveys')
          .set('Cookie', admin)
          .send({
            title: '어시스턴트 테스트',
            questions: [
              { type: 'single_choice', title: '만족하나요?', required: true, options: [{ label: '예' }, { label: '아니오' }, { label: '모름' }] },
              { type: 'text', title: '의견', required: false },
            ],
          })
          .expect(201)
      ).body,
    );
    surveyId = survey.id;
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  describe('스트림을 열기 전의 오류는 일반 JSON 에러', () => {
    it('비로그인 401, 응답자 403', async () => {
      expectApiError(await api().post('/admin/assistant/messages').send({ message: 'x' }), { status: 401, code: 'UNAUTHENTICATED' });
      const respondent = await loginAs(app, 'respondent');
      expectApiError(await api().post('/admin/assistant/messages').set('Cookie', respondent).send({ message: 'x' }), {
        status: 403,
        code: 'FORBIDDEN',
      });
    });

    it('키가 하나도 없으면 503 LLM_DISABLED (F-AST-4)', async () => {
      claude.reset(false);
      openai.reset(false);
      expectApiError(await sendJson({ message: `id ${surveyId} 설문 1번 문항 삭제` }), { status: 503, code: 'LLM_DISABLED' });
    });

    it('빈 메시지는 400, 없는 설문 id 는 404', async () => {
      expectApiError(await sendJson({ message: '  ' }), { status: 400, code: 'VALIDATION_FAILED' });
      expectApiError(await sendJson({ message: 'id 999999 설문 1번 문항 삭제' }), { status: 404, code: 'NOT_FOUND' });
      expect(claude.calls).toHaveLength(0);
    });
  });

  describe('LLM 을 부르지 않는 턴', () => {
    it('대상 설문을 알 수 없으면 최근 설문을 보여 주며 되묻는다 (P8)', async () => {
      const list = await events({ message: '3번 문항 삭제해줘' });
      expect(list.map((e) => e.type)).toEqual(['text-delta', 'result', 'done']);
      expect(textOf(list)).toContain('어느 설문을 고칠까요?');
      expect(textOf(list)).toContain(`#${surveyId} 어시스턴트 테스트`);
      expect(list.at(-2)).toEqual({ type: 'result', intent: 'clarify' });
      expect(list.at(-1)).toEqual({ type: 'done', provider: null, model: null });
      expect(claude.calls).toHaveLength(0);
    });

    it('서로 다른 설문 id 가 둘이면 정중하게 거절한다 (P9)', async () => {
      const list = await events({ message: 'id 1 과 id 2 설문 제목 바꿔줘' });
      expect(textOf(list)).toMatch(/^죄송해요\. 한 번에 여러 설문을/);
      expect(list.at(-2)).toEqual({ type: 'result', intent: 'unsupported', reason: 'multiple_surveys' });
      expect(claude.calls).toHaveLength(0);
    });
  });

  describe('LLM 스트림', () => {
    it('context → status → text-delta… → result → done 순서로, reply 를 나눠 보낸다', async () => {
      const reply = '1번 문항 「만족하나요?」에서 3번 보기 「모름」을 삭제합니다.';
      claude.behavior = {
        text: '',
        chunks: chunked(output({ intent: 'edit', operations: [{ op: 'option.delete', question: 1, option: 3 }] }, reply), 7),
      };

      const list = await events({ message: `id ${surveyId}인 설문의 1번째 문항에서 3번 지워줘` });
      const types = list.map((e) => e.type);
      expect(types[0]).toBe('context');
      expect(types.slice(1, 3)).toEqual(['status', 'status']);
      expect(types.slice(-2)).toEqual(['result', 'done']);
      expect(types.filter((t) => t === 'text-delta').length).toBeGreaterThan(1);
      expect(textOf(list)).toBe(reply);

      expect(list[0]).toMatchObject({ type: 'context', survey: { id: surveyId, title: '어시스턴트 테스트', isLocked: false } });
      expect(list[1]).toEqual({ type: 'status', step: 'planning', attempt: 1 });
      expect(list[2]).toEqual({ type: 'status', step: 'validating', attempt: 1 });
      expect(list.at(-2)).toEqual({
        type: 'result',
        intent: 'edit',
        plan: {
          surveyId,
          baseUpdatedAt: survey.updatedAt,
          operations: [{ op: 'option.delete', question: 1, option: 3 }],
          changes: [{ kind: 'option.delete', question: 1, option: 3, label: '모름' }],
          warnings: [],
        },
      });
      expect(list.at(-1)).toEqual({ type: 'done', provider: 'claude', model: 'claude-test-model' });

      // 프롬프트에는 번호 붙인 스냅샷과 요청이 들어간다
      const [call] = claude.calls;
      expect(call?.user).toContain(`<survey id="${surveyId}"`);
      expect(call?.user).toContain('  3) 모름');
      expect(call?.user).toContain('<request>');
    });

    it('메시지에 id 가 없으면 body 의 surveyId(대화의 현재 대상)를 쓰고 history 를 프롬프트에 넣는다', async () => {
      claude.behavior = { text: output({ intent: 'info' }, '보기는 3개입니다.') };
      const list = await events({
        message: '1번 문항 보기 몇 개야?',
        surveyId,
        history: [{ role: 'user', content: '앞선 질문' }],
      });
      expect(list[0]).toMatchObject({ type: 'context', survey: { id: surveyId } });
      expect(claude.calls[0]?.user).toContain('<turn role="user">앞선 질문</turn>');
    });

    it('지원하지 않는 요청은 모델 reply 대신 서버 고정 문구로 거절한다 (P11)', async () => {
      claude.behavior = { text: output({ intent: 'unsupported', reason: 'generate_text' }, '모델이 쓴 문장') };
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 제목 더 자연스럽게 바꿔줘` });
      expect(textOf(list)).toMatch(/^죄송해요\. 문구를 새로 짓거나 다듬는 기능은 지원되지 않습니다\./);
      expect(textOf(list)).not.toContain('모델이 쓴 문장');
      expect(list.at(-2)).toEqual({ type: 'result', intent: 'unsupported', reason: 'generate_text' });
    });

    it('reply 를 비우면 서버 문구로 채운다', async () => {
      claude.behavior = { text: '<plan>{"intent":"clarify"}</plan>' };
      const list = await events({ message: `id ${surveyId} 설문 그거 바꿔줘` });
      expect(textOf(list)).toContain('문항 번호와 바꿀 내용을 구체적으로');
    });

    it('형식 검증에 실패하면 오류를 붙여 1회 재시도하고, 첫 시도의 출력은 보내지 않는다', async () => {
      claude.enqueue(
        { text: '<plan>{"intent":"edit","operations":[{"op":"question.remove","question":1}]}</plan><reply>첫 시도 문장</reply>' },
        { text: output({ intent: 'edit', operations: [{ op: 'question.delete', question: 1 }] }, '1번 문항을 삭제합니다.') },
      );
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 지워줘` });

      expect(list.filter((e) => e.type === 'status')).toEqual([
        { type: 'status', step: 'planning', attempt: 1 },
        { type: 'status', step: 'validating', attempt: 1 },
        { type: 'status', step: 'retrying', attempt: 2 },
        { type: 'status', step: 'validating', attempt: 2 },
      ]);
      expect(textOf(list)).toBe('1번 문항을 삭제합니다.');
      expect(claude.calls).toHaveLength(2);
      expect(claude.calls[1]?.user).toContain('<validation_errors>');
      expect(claude.calls[1]?.user).toContain('operations.0.op');
    });

    it('plan 으로 시작하지 않는 출력도 재시도 대상이다', async () => {
      claude.enqueue({ text: '네, 알겠습니다. <plan>{}</plan>' }, { text: output({ intent: 'info' }, '확인했습니다.') });
      const list = await events({ message: `id ${surveyId} 설문 보여줘` });
      expect(textOf(list)).toBe('확인했습니다.');
      expect(claude.calls[1]?.user).toContain('<plan> 으로 시작하지 않았습니다');
    });

    it('재시도까지 실패하면 error 이벤트 LLM_FAILED', async () => {
      claude.behavior = { text: '<plan>{not json</plan>' };
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 지워줘` });
      expect(list.at(-1)).toMatchObject({ type: 'error', code: 'LLM_FAILED' });
      expect(list.some((e) => e.type === 'text-delta')).toBe(false);
      expect(claude.calls).toHaveLength(2);
    });

    it('1순위가 첫 delta 전에 실패하면 2순위로 응답한다', async () => {
      claude.behavior = { error: '529 overloaded' };
      openai.behavior = { text: output({ intent: 'info' }, '확인했습니다.') };
      const list = await events({ message: `id ${surveyId} 설문 보여줘` });
      expect(list.at(-1)).toEqual({ type: 'done', provider: 'openai', model: 'openai-test-model' });
    });

    it('reply 도중 Provider 가 끊기면 fallback 없이 error 이벤트로 끝난다', async () => {
      claude.behavior = {
        text: '',
        chunks: ['<plan>{"intent":"info"}</plan><reply>앞부분'],
        errorAfterChunks: 'connection reset',
      };
      const list = await events({ message: `id ${surveyId} 설문 보여줘` });
      expect(textOf(list)).toBe('앞부분');
      expect(list.at(-1)).toMatchObject({ type: 'error', code: 'LLM_FAILED' });
      expect(openai.calls).toHaveLength(0);
    });
  });

  describe('계획 검증 L3~L5 (8-②)', () => {
    it('L3 참조 오류는 구체적인 오류를 붙여 재시도한다', async () => {
      claude.enqueue(
        { text: output({ intent: 'edit', operations: [{ op: 'option.delete', question: 1, option: 9 }] }, '9번 보기를 삭제합니다.') },
        { text: output({ intent: 'clarify' }, '1번 문항의 보기는 3개입니다. 몇 번 보기인가요?') },
      );
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 9번 보기 지워줘` });
      expect(claude.calls).toHaveLength(2);
      expect(claude.calls[1]?.user).toContain('1번 문항의 보기는 3개입니다. 9번을 받았습니다.');
      expect(textOf(list)).not.toContain('9번 보기를 삭제합니다');
      expect(resultOf(list)).toEqual({ type: 'result', intent: 'clarify' });
    });

    it('잠긴 설문에 구조 변경 계획이 오면 모델이 edit 이라 해도 서버가 거절한다 (P1)', async () => {
      await lockSurvey();
      claude.behavior = { text: output({ intent: 'edit', operations: [{ op: 'question.delete', question: 1 }] }, '1번 문항을 삭제합니다.') };
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 삭제해줘` });
      expect(textOf(list)).toBe(`죄송해요. 설문 #${surveyId}에는 응답이 1건 있어 문항 구조를 바꿀 수 없습니다. 제목과 설명은 바꿀 수 있어요.`);
      expect(resultOf(list)).toEqual({ type: 'result', intent: 'unsupported', reason: 'locked' });
      expect(claude.calls).toHaveLength(1);
    });

    it('잠긴 설문도 제목 변경은 제안한다', async () => {
      await lockSurvey();
      claude.behavior = { text: output({ intent: 'edit', operations: [{ op: 'meta.update', title: '하반기 조사' }] }, '제목을 바꿉니다.') };
      const list = await events({ message: `id ${surveyId} 설문 제목을 "하반기 조사"로 바꿔줘` });
      expect(planOf(list).changes).toEqual([{ kind: 'meta.title', before: '어시스턴트 테스트', after: '하반기 조사' }]);
    });

    it('요청에 없는 문구를 넣은 계획은 재시도 없이 generate_text 로 거절한다 (P6)', async () => {
      claude.behavior = { text: output({ intent: 'edit', operations: [{ op: 'question.update', question: 1, title: '만족하시나요?' }] }, '바꿉니다.') };
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 제목 좀 다듬어줘` });
      expect(textOf(list)).toMatch(/^죄송해요\. 문구를 새로 짓거나 다듬는 기능은 지원되지 않습니다\./);
      expect(resultOf(list)).toEqual({ type: 'result', intent: 'unsupported', reason: 'generate_text' });
      expect(claude.calls).toHaveLength(1);
    });

    it('L5 결과가 편집 규칙을 어기면 화면용 문구로 이유를 알리고 되묻기로 끝낸다 (P4)', async () => {
      claude.behavior = {
        text: output(
          { intent: 'edit', operations: [{ op: 'option.delete', question: 1, option: 1 }, { op: 'option.delete', question: 1, option: 2 }] },
          '삭제합니다.',
        ),
      };
      const list = await events({ message: `id ${surveyId} 설문 1번 문항 1번, 2번 보기 지워줘` });
      expect(textOf(list)).toBe('1번 문항: 선택형 문항은 보기를 2개 이상 입력해 주세요.');
      expect(resultOf(list)).toEqual({ type: 'result', intent: 'clarify' });
      expect(claude.calls).toHaveLength(1);
    });

    it('유형 변경은 사라지는 보기와 경고를 plan 에 담는다', async () => {
      claude.behavior = { text: output({ intent: 'edit', operations: [{ op: 'question.changeType', question: 1, to: 'scale' }] }, '척도로 바꿉니다.') };
      const plan = planOf(await events({ message: `id ${surveyId} 설문 1번 문항을 척도로 바꿔줘` }));
      expect(plan.changes).toEqual([
        { kind: 'question.type', question: 1, title: '만족하나요?', before: 'single_choice', after: 'scale', removedOptions: ['예', '아니오', '모름'], addedOptions: [] },
      ]);
      expect(plan.warnings).toEqual(['1번 문항의 보기 3개가 삭제됩니다.']);
    });
  });

  describe('POST /admin/assistant/apply (8-②)', () => {
    const deleteOption = [{ op: 'option.delete' as const, question: 1, option: 3 }];

    it('방금 만든 설문(µs updated_at)에도 SURVEY_CHANGED 오판 없이 적용된다', async () => {
      const res = await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: deleteOption }).expect(200);
      const detail = adminSurveyDetailSchema.parse(res.body);
      expect(detail.questions[0]?.options.map((o) => o.label)).toEqual(['예', '아니오']);
      expect(detail.updatedAt).not.toBe(survey.updatedAt);
    });

    it('스트림의 plan 을 그대로 돌려보내면 적용된다 (유형 변경 + 메타)', async () => {
      claude.behavior = {
        text: output(
          { intent: 'edit', operations: [{ op: 'question.changeType', question: 1, to: 'scale' }, { op: 'meta.update', title: '새 제목' }] },
          '바꿉니다.',
        ),
      };
      const plan = planOf(await events({ message: `id ${surveyId} 설문 1번 문항 척도로, 제목은 새 제목으로` }));
      const detail = adminSurveyDetailSchema.parse((await apply(plan).expect(200)).body);
      expect(detail.title).toBe('새 제목');
      expect(detail.questions[0]).toMatchObject({ type: 'scale', options: [] });
    });

    it('문항 추가: 스트림의 plan 을 적용하면 지정한 위치에 새 문항이 저장된다', async () => {
      const add: EditOperation = { op: 'question.add', type: 'single_choice', title: '근무지', options: ['본사', '지사'], to: 1 };
      claude.behavior = { text: output({ intent: 'edit', operations: [add] }, '1번 위치에 문항을 추가합니다.') };
      const plan = planOf(await events({ message: `id ${surveyId} 설문 맨 앞에 '근무지' 단일 선택 문항 추가해줘. 보기는 '본사', '지사'` }));
      expect(plan.changes).toEqual([{ kind: 'question.add', to: 1, type: 'single_choice', title: '근무지', required: true, options: ['본사', '지사'] }]);
      const detail = adminSurveyDetailSchema.parse((await apply(plan).expect(200)).body);
      expect(detail.questions[0]).toMatchObject({ type: 'single_choice', title: '근무지', required: true, position: 1 });
      expect(detail.questions[0]?.options.map((o) => o.label)).toEqual(['본사', '지사']);
      expect(detail.questions).toHaveLength(survey.questions.length + 1);
    });

    it('잠긴 설문에 문항 추가를 apply 하면 409 SURVEY_LOCKED', async () => {
      await lockSurvey();
      expectApiError(await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: [{ op: 'question.add', type: 'text', title: '의견' }] }), {
        status: 409,
        code: 'SURVEY_LOCKED',
      });
    });

    it('제안 뒤 설문이 바뀌었으면 409 SURVEY_CHANGED', async () => {
      await api().patch(`/admin/surveys/${surveyId}`).set('Cookie', admin).send({ title: '다른 탭에서 수정' }).expect(200);
      expectApiError(await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: deleteOption }), { status: 409, code: 'SURVEY_CHANGED' });
    });

    it('그 사이 응답이 생겨 잠겼으면 구조 변경은 409 SURVEY_LOCKED, 메타 변경은 적용된다', async () => {
      await lockSurvey();
      expectApiError(await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: deleteOption }), { status: 409, code: 'SURVEY_LOCKED' });
      const res = await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: [{ op: 'meta.update', title: '잠겨도 제목은 바뀜' }] }).expect(200);
      expect(adminSurveyDetailSchema.parse(res.body).title).toBe('잠겨도 제목은 바뀜');
    });

    it('현재 구조에서 검증을 통과하지 못하면 422 EDIT_PLAN_INVALID 와 오류 목록', async () => {
      const body = expectApiError(await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: [{ op: 'option.delete', question: 1, option: 9 }] }), {
        status: 422,
        code: 'EDIT_PLAN_INVALID',
      });
      expect(body.details?.operations).toEqual(['1번 문항의 보기는 3개입니다. 9번을 받았습니다.']);
    });

    it('없는 설문 404, 비로그인 401, 응답자 403', async () => {
      expectApiError(await apply({ surveyId: 999_999, baseUpdatedAt: survey.updatedAt, operations: deleteOption }), { status: 404, code: 'NOT_FOUND' });
      expectApiError(await api().post('/admin/assistant/apply').send({ surveyId, baseUpdatedAt: survey.updatedAt, operations: deleteOption }), {
        status: 401,
        code: 'UNAUTHENTICATED',
      });
      const respondent = await loginAs(app, 'respondent');
      expectApiError(await apply({ surveyId, baseUpdatedAt: survey.updatedAt, operations: deleteOption }, respondent), { status: 403, code: 'FORBIDDEN' });
    });
  });
});
