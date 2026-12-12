import { adminSurveyPageSchema } from '@survey/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { questions, responses, surveys, users } from '../src/db/schema.js';
import { createTestApp } from './helpers/create-test-app.js';
import { createTestDb, resetDb, TEST_USERS } from './helpers/db.js';
import { expectApiError, loginAs, server } from './helpers/http.js';

describe('F-SVY-5 관리자 설문 목록 (GET /admin/surveys)', () => {
  let app: NestExpressApplication;
  const testDb = createTestDb();

  beforeAll(async () => {
    await resetDb(testDb.db);
    const { db } = testDb;
    const [admin] = await db.select().from(users).where(eq(users.email, TEST_USERS.admin.email));
    const [respondent] = await db.select().from(users).where(eq(users.email, TEST_USERS.respondent.email));
    if (!admin || !respondent) throw new Error('테스트 계정이 없습니다');

    // 설문 A: 문항 3, 응답 1 / 설문 B: 문항 1, 응답 0  → id 와 개수가 엇갈리게 만들어 상관 서브쿼리 오류를 잡는다
    const [a] = await db.insert(surveys).values({ title: 'A', createdBy: admin.id, status: 'published' }).returning();
    const [b] = await db.insert(surveys).values({ title: 'B', createdBy: admin.id }).returning();
    if (!a || !b) throw new Error('설문 생성 실패');
    await db.insert(questions).values([
      { surveyId: a.id, type: 'text', title: 'a1', position: 1 },
      { surveyId: a.id, type: 'text', title: 'a2', position: 2 },
      { surveyId: a.id, type: 'scale', title: 'a3', position: 3 },
      { surveyId: b.id, type: 'text', title: 'b1', position: 1 },
    ]);
    await db.insert(responses).values({ surveyId: a.id, userId: respondent.id });

    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await testDb.pool.end();
  });

  it('설문별 문항 수·응답 수를 정확히 센다', async () => {
    const cookie = await loginAs(app, 'admin');
    const res = await request(server(app)).get('/admin/surveys').set('Cookie', cookie).expect(200);
    const { items } = adminSurveyPageSchema.parse(res.body);
    const byTitle = Object.fromEntries(items.map((s) => [s.title, s]));

    expect(byTitle.A).toMatchObject({ questionCount: 3, responseCount: 1, status: 'published' });
    expect(byTitle.B).toMatchObject({ questionCount: 1, responseCount: 0, status: 'draft' });
  });

  it('응답에 내부 필드(createdBy 등)가 포함되지 않는다', async () => {
    const cookie = await loginAs(app, 'admin');
    const res = await request(server(app)).get('/admin/surveys').set('Cookie', cookie).expect(200);
    expect(res.body.items[0]).not.toHaveProperty('createdBy');
  });

  describe('페이지네이션 (?page&pageSize)', () => {
    const getPage = async (query: string) => {
      const cookie = await loginAs(app, 'admin');
      const res = await request(server(app)).get(`/admin/surveys${query}`).set('Cookie', cookie).expect(200);
      return adminSurveyPageSchema.parse(res.body);
    };

    it('query 가 없으면 1페이지·기본 크기 20', async () => {
      expect(await getPage('')).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    });

    it('최근 수정순으로 페이지를 나누고 total 은 전체 건수', async () => {
      const first = await getPage('?page=1&pageSize=1');
      const second = await getPage('?page=2&pageSize=1');
      expect(first).toMatchObject({ page: 1, pageSize: 1, total: 2 });
      expect(first.items.map((s) => s.title)).toEqual(['B']);
      expect(second.items.map((s) => s.title)).toEqual(['A']);
    });

    it('범위를 넘은 page 는 빈 items 와 실제 total', async () => {
      expect(await getPage('?page=3&pageSize=1')).toEqual({ items: [], total: 2, page: 3, pageSize: 1 });
    });

    it.each(['?page=0', '?page=abc', '?pageSize=0', '?pageSize=101'])('잘못된 query %s → 400', async (query) => {
      const cookie = await loginAs(app, 'admin');
      const res = await request(server(app)).get(`/admin/surveys${query}`).set('Cookie', cookie);
      expectApiError(res, { status: 400, code: 'VALIDATION_FAILED' });
    });
  });
});
