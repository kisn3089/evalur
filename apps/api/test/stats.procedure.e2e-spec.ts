import { type AdminSurveyDetail, adminSurveyDetailSchema, surveyStatsSchema, textAnswerPageSchema } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { answers, responses, users } from '../src/db/schema.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

/**
 * sp_survey_stats 통합 테스트 (docs/SPEC.md 3.6) — 실제 Postgres 에서 HTTP 경로 그대로.
 * 응답은 DB 에 직접 넣어 경우를 정확히 만든다(제출 API 는 responses.e2e-spec 에서 검증).
 */
describe('F-STAT-1 저장 프로시저 집계 (GET /admin/surveys/:id/stats)', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();
  let admin: string;
  let survey: AdminSurveyDetail;
  let userSeq = 0;

  const api = () => request(server(app));
  const stats = async (id = survey.id) =>
    surveyStatsSchema.parse((await api().get(`/admin/surveys/${id}/stats`).set('Cookie', admin).expect(200)).body);
  const q = (i: number) => {
    const question = survey.questions[i];
    if (!question) throw new Error(`문항 ${i} 없음`);
    return question;
  };
  const opt = (qi: number, oi: number) => {
    const option = q(qi).options[oi];
    if (!option) throw new Error(`보기 ${qi}.${oi} 없음`);
    return option.id;
  };

  /** 응답 1건: rows 는 answers 행 (option/text/scale 중 하나씩) */
  const respond = async (rows: Array<{ questionId: number; optionId?: number; textValue?: string; scaleValue?: number }>) => {
    userSeq += 1;
    const [user] = await testDb.db
      .insert(users)
      .values({ email: `u${userSeq}@test.local`, name: 'u', role: 'respondent', passwordHash: await hashPassword('x') })
      .returning();
    const [response] = await testDb.db.insert(responses).values({ surveyId: survey.id, userId: user?.id ?? 0 }).returning();
    if (rows.length > 0) await testDb.db.insert(answers).values(rows.map((r) => ({ responseId: response?.id ?? 0, ...r })));
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDb(testDb.db);
    admin = await loginAs(app, 'admin');
    survey = adminSurveyDetailSchema.parse(
      (
        await api()
          .post('/admin/surveys')
          .set('Cookie', admin)
          .send({
            title: '집계',
            questions: [
              { type: 'single_choice', title: '단일', required: true, options: [{ label: 'A' }, { label: 'B' }, { label: 'C' }] },
              { type: 'multiple_choice', title: '다중', required: false, options: [{ label: 'x' }, { label: 'y' }, { label: 'z' }] },
              { type: 'scale', title: '척도', required: true },
              { type: 'text', title: '주관식', required: false },
            ],
          })
          .expect(201)
      ).body,
    );
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('응답 0건: 모든 보기 count 0·ratio 0, 척도 평균 null·분포 1~5 모두 0, 주관식 0', async () => {
    const s = await stats();
    expect(s).toMatchObject({ surveyId: survey.id, totalResponses: 0 });
    expect(s.questions.map((x) => x.answeredCount)).toEqual([0, 0, 0, 0]);
    expect(s.questions[0]?.options?.map((o) => [o.label, o.count, o.ratio])).toEqual([
      ['A', 0, 0],
      ['B', 0, 0],
      ['C', 0, 0],
    ]);
    expect(s.questions[2]?.scale).toEqual({
      average: null,
      distribution: [1, 2, 3, 4, 5].map((value) => ({ value, count: 0 })),
    });
    expect(s.questions[3]?.textCount).toBe(0);
    // 유형에 맞지 않는 필드는 null
    expect(s.questions[0]).toMatchObject({ scale: null, textCount: null });
    expect(s.questions[2]).toMatchObject({ options: null, textCount: null });
  });

  it('응답 0건인 보기도 결과에 남고, 비율 분모는 그 문항에 답한 응답 수', async () => {
    await respond([{ questionId: q(0).id, optionId: opt(0, 0) }, { questionId: q(2).id, scaleValue: 5 }]);
    await respond([{ questionId: q(0).id, optionId: opt(0, 0) }, { questionId: q(2).id, scaleValue: 4 }]);
    await respond([{ questionId: q(0).id, optionId: opt(0, 1) }, { questionId: q(2).id, scaleValue: 4 }]);

    const single = (await stats()).questions[0];
    expect(single?.answeredCount).toBe(3);
    expect(single?.options?.map((o) => [o.label, o.count, o.ratio])).toEqual([
      ['A', 2, 66.7],
      ['B', 1, 33.3],
      ['C', 0, 0],
    ]);
  });

  it('다중 선택: 응답자 수는 DISTINCT response, 비율 합은 100% 를 넘을 수 있다. 건너뛴 응답은 분모에서 빠진다', async () => {
    await respond([{ questionId: q(1).id, optionId: opt(1, 0) }, { questionId: q(1).id, optionId: opt(1, 1) }]);
    await respond([{ questionId: q(1).id, optionId: opt(1, 0) }]);
    await respond([{ questionId: q(2).id, scaleValue: 3 }]); // 다중 선택 문항은 건너뜀

    const s = await stats();
    const multi = s.questions[1];
    expect(s.totalResponses).toBe(3);
    expect(multi?.answeredCount).toBe(2);
    expect(multi?.options?.map((o) => [o.label, o.count, o.ratio])).toEqual([
      ['x', 2, 100],
      ['y', 1, 50],
      ['z', 0, 0],
    ]);
    const sum = (multi?.options ?? []).reduce((acc, o) => acc + o.ratio, 0);
    expect(sum).toBeGreaterThan(100);
  });

  it('척도: 평균은 소수 둘째 자리 반올림, 분포는 점수별 count', async () => {
    for (const value of [5, 4, 4]) await respond([{ questionId: q(2).id, scaleValue: value }]);
    const scale = (await stats()).questions[2]?.scale;
    expect(scale?.average).toBe(4.33);
    expect(scale?.distribution).toEqual([
      { value: 1, count: 0 },
      { value: 2, count: 0 },
      { value: 3, count: 0 },
      { value: 4, count: 2 },
      { value: 5, count: 1 },
    ]);
  });

  it('척도 전체 평균(overallScaleAverage): 응답이 없으면 null', async () => {
    expect((await stats()).overallScaleAverage).toBeNull();
  });

  it('척도 전체 평균은 모든 척도 응답의 가중 평균 (문항별 평균의 평균이 아님)', async () => {
    const two = adminSurveyDetailSchema.parse(
      (
        await api()
          .post('/admin/surveys')
          .set('Cookie', admin)
          .send({
            title: '척도 2개',
            questions: [
              { type: 'scale', title: '척도 A', required: false },
              { type: 'scale', title: '척도 B', required: false },
              { type: 'single_choice', title: '선택', required: false, options: [{ label: 'o' }, { label: 'p' }] },
            ],
          })
          .expect(201)
      ).body,
    );
    survey = two;
    // 척도 A: 5, 5, 5 (평균 5) / 척도 B: 1 (평균 1)
    // 문항별 평균의 평균 = 3, 응답 가중 평균 = (5+5+5+1)/4 = 4
    await respond([{ questionId: q(0).id, scaleValue: 5 }, { questionId: q(1).id, scaleValue: 1 }]);
    await respond([{ questionId: q(0).id, scaleValue: 5 }]);
    await respond([{ questionId: q(0).id, scaleValue: 5 }, { questionId: q(2).id, optionId: opt(2, 0) }]);

    const s = await stats(two.id);
    expect(s.questions.map((x) => x.scale?.average ?? null)).toEqual([5, 1, null]);
    expect(s.overallScaleAverage).toBe(4);
  });

  it('문항이 position 순서로 나온다', async () => {
    expect((await stats()).questions.map((x) => x.position)).toEqual([1, 2, 3, 4]);
  });

  it('없는 설문은 SQLSTATE P0002 → 404 NOT_FOUND', async () => {
    expectApiError(await api().get('/admin/surveys/999999/stats').set('Cookie', admin), { status: 404, code: 'NOT_FOUND' });
  });

  describe('F-STAT-3 주관식 원문 (GET /admin/questions/:id/text-answers)', () => {
    it('최신순 커서 페이지, 마지막 페이지의 nextCursor 는 null', async () => {
      for (const text of ['첫째', '둘째', '셋째']) await respond([{ questionId: q(3).id, textValue: text }]);
      const page1 = textAnswerPageSchema.parse(
        (await api().get(`/admin/questions/${q(3).id}/text-answers?limit=2`).set('Cookie', admin).expect(200)).body,
      );
      expect(page1.items.map((i) => i.text)).toEqual(['셋째', '둘째']);
      expect(page1.total).toBe(3);
      expect(page1.nextCursor).not.toBeNull();

      const page2 = textAnswerPageSchema.parse(
        (
          await api()
            .get(`/admin/questions/${q(3).id}/text-answers?limit=2&cursor=${page1.nextCursor}`)
            .set('Cookie', admin)
            .expect(200)
        ).body,
      );
      expect(page2.items.map((i) => i.text)).toEqual(['첫째']);
      expect(page2.nextCursor).toBeNull();
    });

    it('주관식이 아니면 400, limit 범위 밖은 400, 없는 문항 404, 응답자 403', async () => {
      expectApiError(await api().get(`/admin/questions/${q(0).id}/text-answers`).set('Cookie', admin), {
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expectApiError(await api().get(`/admin/questions/${q(3).id}/text-answers?limit=101`).set('Cookie', admin), {
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      expectApiError(await api().get('/admin/questions/999999/text-answers').set('Cookie', admin), {
        status: 404,
        code: 'NOT_FOUND',
      });
      const respondent = await loginAs(app, 'respondent');
      expectApiError(await api().get(`/admin/surveys/${survey.id}/stats`).set('Cookie', respondent), {
        status: 403,
        code: 'FORBIDDEN',
      });
    });
  });
});
