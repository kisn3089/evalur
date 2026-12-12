import { adminSurveyDetailSchema, type SurveyCreateInput } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { responses, users } from '../src/db/schema.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb, TEST_USERS } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

const sampleSurvey: SurveyCreateInput = {
  title: '  교육 만족도  ',
  description: '설명',
  questions: [
    { type: 'single_choice', title: '가장 좋았던 과정', required: true, options: [{ label: 'A' }, { label: 'B' }] },
    { type: 'multiple_choice', title: '다음 주제', required: false, options: [{ label: 'x' }, { label: 'y' }, { label: 'z' }] },
    { type: 'scale', title: '만족도', required: true },
    { type: 'text', title: '의견', required: false },
  ],
};

describe('F-SVY 관리자 설문 관리', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();
  let admin: string;

  const api = () => request(server(app));
  const create = async (body: SurveyCreateInput = sampleSurvey) => {
    const res = await api().post('/admin/surveys').set('Cookie', admin).send(body).expect(201);
    return adminSurveyDetailSchema.parse(res.body);
  };
  /** 응답 1건을 DB 에 직접 넣어 설문을 잠근다 (응답 제출 API 는 Phase 3) */
  const addResponse = async (surveyId: number) => {
    const [respondent] = await testDb.db.select().from(users).where(eq(users.email, TEST_USERS.respondent.email));
    if (!respondent) throw new Error('응답자 계정이 없습니다');
    await testDb.db.insert(responses).values({ surveyId, userId: respondent.id });
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    admin = await loginAs(app, 'admin');
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  describe('POST /admin/surveys (F-SVY-1)', () => {
    it('draft 로 생성되고 문항·보기는 배열 순서대로 position 1부터', async () => {
      const survey = await create();
      expect(survey).toMatchObject({ title: '교육 만족도', status: 'draft', isLocked: false, responseCount: 0 });
      expect(survey.questions.map((q) => [q.position, q.type])).toEqual([
        [1, 'single_choice'],
        [2, 'multiple_choice'],
        [3, 'scale'],
        [4, 'text'],
      ]);
      expect(survey.questions[1]?.options.map((o) => [o.position, o.label])).toEqual([
        [1, 'x'],
        [2, 'y'],
        [3, 'z'],
      ]);
      expect(survey.questions[2]?.options).toEqual([]);
    });

    it('형식 오류는 400 VALIDATION_FAILED 와 경로별 details', async () => {
      const res = await api()
        .post('/admin/surveys')
        .set('Cookie', admin)
        .send({
          title: '',
          questions: [{ type: 'single_choice', title: 'q', required: true, options: [{ label: 'a' }, { label: 'a' }] }],
        });
      const body = expectApiError(res, { status: 400, code: 'VALIDATION_FAILED' });
      expect(Object.keys(body.details ?? {}).sort()).toEqual(['questions.0.options.1.label', 'title']);
    });

    it('요청 본문에 status 를 넣어도 draft 로 만든다', async () => {
      const res = await api()
        .post('/admin/surveys')
        .set('Cookie', admin)
        .send({ ...sampleSurvey, status: 'published' })
        .expect(201);
      expect(res.body.status).toBe('draft');
    });
  });

  describe('GET /admin/surveys/:id', () => {
    it('없는 설문은 404, 숫자가 아닌 id 는 400', async () => {
      expectApiError(await api().get('/admin/surveys/9999').set('Cookie', admin), { status: 404, code: 'NOT_FOUND' });
      expectApiError(await api().get('/admin/surveys/abc').set('Cookie', admin), {
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    });
  });

  describe('PATCH /admin/surveys/:id (F-SVY-3·4)', () => {
    it('제목·설명을 바꾸고 수정일이 갱신된다', async () => {
      const survey = await create();
      const res = await api()
        .patch(`/admin/surveys/${survey.id}`)
        .set('Cookie', admin)
        .send({ title: '새 제목', description: '' })
        .expect(200);
      const updated = adminSurveyDetailSchema.parse(res.body);
      expect(updated).toMatchObject({ title: '새 제목', description: '' });
      expect(new Date(updated.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(survey.updatedAt).getTime());
    });

    it('draft → published → closed → published', async () => {
      const { id } = await create();
      for (const status of ['published', 'closed', 'published'] as const) {
        const res = await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ status }).expect(200);
        expect(res.body.status).toBe(status);
      }
    });

    it('draft → closed 는 409 INVALID_STATUS_TRANSITION', async () => {
      const { id } = await create();
      const res = await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ status: 'closed' });
      const body = expectApiError(res, { status: 409, code: 'INVALID_STATUS_TRANSITION' });
      expect(body.details?.status?.[0]).toContain('draft → closed');
    });

    it('응답이 있으면 published → draft 는 409, 마감과 제목 수정은 허용', async () => {
      const { id } = await create();
      await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ status: 'published' }).expect(200);
      await addResponse(id);

      expectApiError(await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ status: 'draft' }), {
        status: 409,
        code: 'INVALID_STATUS_TRANSITION',
      });
      await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ title: '잠겨도 제목은 수정' }).expect(200);
      const closed = await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({ status: 'closed' }).expect(200);
      expect(closed.body).toMatchObject({ status: 'closed', isLocked: true, responseCount: 1 });
    });

    it('변경할 항목이 없으면 400', async () => {
      const { id } = await create();
      expectApiError(await api().patch(`/admin/surveys/${id}`).set('Cookie', admin).send({}), {
        status: 400,
        code: 'VALIDATION_FAILED',
      });
    });
  });

  describe('PUT /admin/surveys/:id/questions (F-SVY-1~3)', () => {
    it('응답이 없으면 구조 전체를 교체한다', async () => {
      const { id } = await create();
      const res = await api()
        .put(`/admin/surveys/${id}/questions`)
        .set('Cookie', admin)
        .send({ questions: [{ type: 'text', title: '하나만', required: true }] })
        .expect(200);
      const updated = adminSurveyDetailSchema.parse(res.body);
      expect(updated.questions).toHaveLength(1);
      expect(updated.questions[0]).toMatchObject({ position: 1, type: 'text', title: '하나만', options: [] });

      const { rows } = await testDb.pool.query('SELECT count(*)::int AS n FROM question_options');
      expect(rows[0].n).toBe(0); // 이전 보기는 cascade 로 함께 삭제
    });

    it('응답이 1건이라도 있으면 409 SURVEY_LOCKED, 구조는 그대로', async () => {
      const survey = await create();
      await addResponse(survey.id);

      const res = await api()
        .put(`/admin/surveys/${survey.id}/questions`)
        .set('Cookie', admin)
        .send({ questions: [{ type: 'text', title: 'x', required: true }] });
      expectApiError(res, { status: 409, code: 'SURVEY_LOCKED' });

      const after = adminSurveyDetailSchema.parse(
        (await api().get(`/admin/surveys/${survey.id}`).set('Cookie', admin).expect(200)).body,
      );
      expect(after.isLocked).toBe(true);
      expect(after.questions.map((q) => q.id)).toEqual(survey.questions.map((q) => q.id));
    });

    it('없는 설문은 404', async () => {
      expectApiError(
        await api()
          .put('/admin/surveys/9999/questions')
          .set('Cookie', admin)
          .send({ questions: [{ type: 'text', title: 'x', required: true }] }),
        { status: 404, code: 'NOT_FOUND' },
      );
    });
  });
});
