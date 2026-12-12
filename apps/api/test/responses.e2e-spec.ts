import {
  type AdminSurveyDetail,
  adminSurveyDetailSchema,
  respondentSurveyDetailSchema,
  respondentSurveyPageSchema,
  type SurveyCreateInput,
} from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb, TEST_USERS } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

const surveyInput = (title: string): SurveyCreateInput => ({
  title,
  description: '',
  questions: [
    { type: 'single_choice', title: '단일', required: true, options: [{ label: 'A' }, { label: 'B' }] },
    { type: 'multiple_choice', title: '다중', required: false, options: [{ label: 'x' }, { label: 'y' }, { label: 'z' }] },
    { type: 'scale', title: '척도', required: true },
    { type: 'text', title: '주관식', required: false },
  ],
});

/** 설문 구조에서 유효한 전체 응답을 만든다 */
const fullAnswers = (s: AdminSurveyDetail) => {
  const [single, multi, scale, text] = s.questions;
  if (!single || !multi || !scale || !text) throw new Error('문항 구조가 예상과 다릅니다');
  return [
    { type: 'single_choice', questionId: single.id, optionId: single.options[1]?.id },
    { type: 'multiple_choice', questionId: multi.id, optionIds: [multi.options[0]?.id, multi.options[2]?.id] },
    { type: 'scale', questionId: scale.id, value: 4 },
    { type: 'text', questionId: text.id, text: '  좋았습니다  ' },
  ];
};

describe('F-RSP 응답 제출', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();
  let admin: string;
  let respondent: string;

  const api = () => request(server(app));
  /** 관리자 API 로 설문을 만들고 원하는 상태로 둔다 */
  const createSurvey = async (title: string, status: 'draft' | 'published' | 'closed' = 'published') => {
    const created = adminSurveyDetailSchema.parse(
      (await api().post('/admin/surveys').set('Cookie', admin).send(surveyInput(title)).expect(201)).body,
    );
    if (status !== 'draft') {
      await api().patch(`/admin/surveys/${created.id}`).set('Cookie', admin).send({ status: 'published' }).expect(200);
    }
    if (status === 'closed') {
      await api().patch(`/admin/surveys/${created.id}`).set('Cookie', admin).send({ status: 'closed' }).expect(200);
    }
    return created;
  };
  const submit = (surveyId: number, answers: unknown[], cookie = respondent) =>
    api().post(`/surveys/${surveyId}/responses`).set('Cookie', cookie).send({ answers });

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    admin = await loginAs(app, 'admin');
    respondent = await loginAs(app, 'respondent');
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  describe('GET /surveys, /surveys/:id (F-RSP-1, F-SVY-6)', () => {
    it('진행 중 설문만 목록에 나오고 응답 여부를 함께 준다', async () => {
      const open = await createSurvey('진행 중');
      await createSurvey('작성 중', 'draft');
      await createSurvey('마감', 'closed');

      const list = respondentSurveyPageSchema.parse((await api().get('/surveys').set('Cookie', respondent).expect(200)).body);
      expect(list).toEqual({
        items: [{ id: open.id, title: '진행 중', description: '', questionCount: 4, hasResponded: false }],
        total: 1,
        page: 1,
        pageSize: 20,
      });
    });

    it('목록은 페이지로 나뉘고 total 은 진행 중 설문만 센다', async () => {
      const older = await createSurvey('먼저');
      const newer = await createSurvey('나중');
      await createSurvey('작성 중', 'draft');

      const page = async (n: number) =>
        respondentSurveyPageSchema.parse(
          (await api().get(`/surveys?page=${n}&pageSize=1`).set('Cookie', respondent).expect(200)).body,
        );
      const [first, second] = [await page(1), await page(2)];
      expect(first.total).toBe(2);
      expect(first.items.map((s) => s.id)).toEqual([newer.id]);
      expect(second.items.map((s) => s.id)).toEqual([older.id]);
      expectApiError(await api().get('/surveys?pageSize=101').set('Cookie', respondent), {
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    });

    it('응답자에게 draft·closed 상세는 404, 관리자는 미리보기로 모든 상태를 본다', async () => {
      const draft = await createSurvey('작성 중', 'draft');
      const closed = await createSurvey('마감', 'closed');
      for (const id of [draft.id, closed.id]) {
        expectApiError(await api().get(`/surveys/${id}`).set('Cookie', respondent), { status: 404, code: 'NOT_FOUND' });
      }
      const preview = respondentSurveyDetailSchema.parse(
        (await api().get(`/surveys/${draft.id}`).set('Cookie', admin).expect(200)).body,
      );
      expect(preview).toMatchObject({ status: 'draft', hasResponded: false });
      expect(preview.questions).toHaveLength(4);
    });
  });

  describe('POST /surveys/:id/responses (F-RSP-2·3)', () => {
    it('제출하면 201, 다중 선택은 보기마다 한 행, 이후 목록·상세에 응답 완료', async () => {
      const survey = await createSurvey('설문');
      const res = await submit(survey.id, fullAnswers(survey)).expect(201);
      expect(res.body).toMatchObject({ responseId: expect.any(Number), submittedAt: expect.any(String) });

      const { rows } = await testDb.pool.query(
        'SELECT q.type, a.option_id, a.text_value, a.scale_value FROM answers a JOIN questions q ON q.id = a.question_id ORDER BY q.position, a.option_id',
      );
      expect(rows.map((r) => r.type)).toEqual(['single_choice', 'multiple_choice', 'multiple_choice', 'scale', 'text']);
      expect(rows.at(-1)?.text_value).toBe('좋았습니다');

      const list = respondentSurveyPageSchema.parse((await api().get('/surveys').set('Cookie', respondent)).body);
      expect(list.items[0]?.hasResponded).toBe(true);
      const detail = respondentSurveyDetailSchema.parse((await api().get(`/surveys/${survey.id}`).set('Cookie', respondent)).body);
      expect(detail.hasResponded).toBe(true);
    });

    it('필수 문항만 답해도 된다', async () => {
      const survey = await createSurvey('설문');
      const [single, , scale] = fullAnswers(survey);
      await submit(survey.id, [single, scale]).expect(201);
    });

    it('같은 사용자가 다시 제출하면 409 ALREADY_RESPONDED', async () => {
      const survey = await createSurvey('설문');
      await submit(survey.id, fullAnswers(survey)).expect(201);
      expectApiError(await submit(survey.id, fullAnswers(survey)), { status: 409, code: 'ALREADY_RESPONDED' });
    });

    it('동시에 두 번 제출해도 1건만 저장된다 (UNIQUE 제약)', async () => {
      const survey = await createSurvey('설문');
      const results = await Promise.all([submit(survey.id, fullAnswers(survey)), submit(survey.id, fullAnswers(survey))]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const conflict = results.find((r) => r.status === 409);
      if (conflict) expectApiError(conflict, { status: 409, code: 'ALREADY_RESPONDED' });

      const { rows } = await testDb.pool.query('SELECT count(*)::int AS n FROM responses WHERE survey_id = $1', [survey.id]);
      expect(rows[0].n).toBe(1);
    });

    it('필수 누락·다른 문항의 보기는 400 INVALID_ANSWER, 문항별 details', async () => {
      const survey = await createSurvey('설문');
      const other = await createSurvey('다른 설문');
      const [single, multi, scale] = survey.questions;
      const otherOption = other.questions[0]?.options[0]?.id;

      const res = await submit(survey.id, [
        { type: 'single_choice', questionId: single?.id, optionId: otherOption },
      ]);
      const body = expectApiError(res, { status: 400, code: 'INVALID_ANSWER' });
      expect(body.details).toEqual({
        [`answers.${single?.id}`]: ['이 문항의 보기가 아닙니다.'],
        [`answers.${scale?.id}`]: ['필수 문항입니다.'],
      });
      expect(Object.keys(body.details ?? {})).not.toContain(`answers.${multi?.id}`); // 선택 문항은 누락 허용

      const { rows } = await testDb.pool.query('SELECT count(*)::int AS n FROM responses');
      expect(rows[0].n).toBe(0); // 실패하면 아무것도 저장되지 않는다
    });

    it('형식 오류(척도 6점)는 400 VALIDATION_FAILED', async () => {
      const survey = await createSurvey('설문');
      const answers = fullAnswers(survey).map((a) => (a.type === 'scale' ? { ...a, value: 6 } : a));
      expectApiError(await submit(survey.id, answers), { status: 400, code: 'VALIDATION_FAILED' });
    });

    it('마감된 설문은 409 SURVEY_NOT_OPEN, 작성 중·없는 설문은 404', async () => {
      const closed = await createSurvey('마감', 'closed');
      expectApiError(await submit(closed.id, fullAnswers(closed)), { status: 409, code: 'SURVEY_NOT_OPEN' });

      const draft = await createSurvey('작성 중', 'draft');
      expectApiError(await submit(draft.id, fullAnswers(draft)), { status: 404, code: 'NOT_FOUND' });
      expectApiError(await submit(9999, []), { status: 404, code: 'NOT_FOUND' });
    });

    it('관리자는 제출할 수 없다 (403) — 관리자 응답이 집계에 섞이지 않게', async () => {
      const survey = await createSurvey('설문');
      expectApiError(await submit(survey.id, fullAnswers(survey), admin), { status: 403, code: 'FORBIDDEN' });
    });

    it('body 의 userId 는 무시하고 세션 사용자로 저장한다', async () => {
      const survey = await createSurvey('설문');
      await api()
        .post(`/surveys/${survey.id}/responses`)
        .set('Cookie', respondent)
        .send({ answers: fullAnswers(survey), userId: 1 })
        .expect(201);
      const { rows } = await testDb.pool.query(
        'SELECT u.email FROM responses r JOIN users u ON u.id = r.user_id WHERE r.survey_id = $1',
        [survey.id],
      );
      expect(rows).toEqual([{ email: TEST_USERS.respondent.email }]);
    });

    it('응답이 생기면 관리자 구조 변경이 409 SURVEY_LOCKED 로 막힌다', async () => {
      const survey = await createSurvey('설문');
      await submit(survey.id, fullAnswers(survey)).expect(201);
      expectApiError(
        await api()
          .put(`/admin/surveys/${survey.id}/questions`)
          .set('Cookie', admin)
          .send({ questions: [{ type: 'text', title: 'x', required: true }] }),
        { status: 409, code: 'SURVEY_LOCKED' },
      );
    });
  });
});
