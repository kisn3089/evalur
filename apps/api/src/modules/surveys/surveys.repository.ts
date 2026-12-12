import { Inject, Injectable } from '@nestjs/common';
import type { QuestionInput, SurveyStatus } from '@survey/shared';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { Database, DbExecutor } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { questionOptions, questions, responses, surveys } from '../../db/schema.js';

export type SurveyRow = typeof surveys.$inferSelect;
export type QuestionRow = typeof questions.$inferSelect;
export type OptionRow = typeof questionOptions.$inferSelect;
/** 목록 한 페이지 범위 (OFFSET 방식) */
export type PageRange = { limit: number; offset: number };

@Injectable()
export class SurveysRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** 트랜잭션 밖 조회용 기본 실행기(커넥션 풀) */
  get reader(): DbExecutor {
    return this.db;
  }

  /**
   * 관리자 목록: 문항 수·응답 수를 설문별로 미리 집계한 서브쿼리를 LEFT JOIN 한다.
   * 주의: 단일 테이블 select 에서 Drizzle 은 컬럼을 테이블 이름 없이("id") 렌더링하므로,
   * sql`` 안의 상관 서브쿼리에 ${surveys.id} 를 쓰면 서브쿼리 안쪽 테이블의 id 로 해석된다.
   */
  listForAdmin({ limit, offset }: PageRange) {
    const questionCounts = this.db
      .select({ surveyId: questions.surveyId, n: count().as('question_count') })
      .from(questions)
      .groupBy(questions.surveyId)
      .as('qc');
    const responseCounts = this.db
      .select({ surveyId: responses.surveyId, n: count().as('response_count') })
      .from(responses)
      .groupBy(responses.surveyId)
      .as('rc');

    return this.db
      .select({
        id: surveys.id,
        title: surveys.title,
        status: surveys.status,
        updatedAt: surveys.updatedAt,
        questionCount: sql<number>`coalesce(${questionCounts.n}, 0)::int`,
        responseCount: sql<number>`coalesce(${responseCounts.n}, 0)::int`,
      })
      .from(surveys)
      .leftJoin(questionCounts, eq(questionCounts.surveyId, surveys.id))
      .leftJoin(responseCounts, eq(responseCounts.surveyId, surveys.id))
      .orderBy(desc(surveys.updatedAt), desc(surveys.id))
      .limit(limit)
      .offset(offset);
  }

  async countAll(): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(surveys);
    return row?.n ?? 0;
  }

  /**
   * 응답자 목록: 진행 중(published) 설문 + 문항 수 + 이 사용자의 응답 여부.
   * 집계·응답 여부는 GROUP BY/필터 서브쿼리를 LEFT JOIN (상관 서브쿼리 금지, CLAUDE.md 참고).
   */
  listPublishedForUser(userId: number, { limit, offset }: PageRange) {
    const questionCounts = this.db
      .select({ surveyId: questions.surveyId, n: count().as('question_count') })
      .from(questions)
      .groupBy(questions.surveyId)
      .as('qc');
    const mine = this.db
      .select({ surveyId: responses.surveyId })
      .from(responses)
      .where(eq(responses.userId, userId))
      .as('mine');

    return this.db
      .select({
        id: surveys.id,
        title: surveys.title,
        description: surveys.description,
        questionCount: sql<number>`coalesce(${questionCounts.n}, 0)::int`,
        hasResponded: sql<boolean>`(${mine.surveyId} IS NOT NULL)`,
      })
      .from(surveys)
      .leftJoin(questionCounts, eq(questionCounts.surveyId, surveys.id))
      .leftJoin(mine, eq(mine.surveyId, surveys.id))
      .where(eq(surveys.status, 'published'))
      .orderBy(desc(surveys.updatedAt), desc(surveys.id))
      .limit(limit)
      .offset(offset);
  }

  async countPublished(): Promise<number> {
    const [row] = await this.db.select({ n: count() }).from(surveys).where(eq(surveys.status, 'published'));
    return row?.n ?? 0;
  }

  async hasResponded(db: DbExecutor, surveyId: number, userId: number): Promise<boolean> {
    const [row] = await db
      .select({ id: responses.id })
      .from(responses)
      .where(and(eq(responses.surveyId, surveyId), eq(responses.userId, userId)));
    return row !== undefined;
  }

  async findSurvey(db: DbExecutor, id: number): Promise<SurveyRow | null> {
    const [row] = await db.select().from(surveys).where(eq(surveys.id, id));
    return row ?? null;
  }

  /**
   * 설문 행을 잠근다(SELECT … FOR UPDATE). 구조 교체·상태 변경과 응답 제출(FOR SHARE)의 순서를 정한다.
   * 트랜잭션 안에서만 의미가 있다.
   */
  async lockSurvey(tx: DbExecutor, id: number): Promise<SurveyRow | null> {
    const [row] = await tx.select().from(surveys).where(eq(surveys.id, id)).for('update');
    return row ?? null;
  }

  async countResponses(db: DbExecutor, surveyId: number): Promise<number> {
    const [row] = await db.select({ n: count() }).from(responses).where(eq(responses.surveyId, surveyId));
    return row?.n ?? 0;
  }

  async countQuestions(db: DbExecutor, surveyId: number): Promise<number> {
    const [row] = await db.select({ n: count() }).from(questions).where(eq(questions.surveyId, surveyId));
    return row?.n ?? 0;
  }

  /** 문항과 보기를 position 순으로. 보기는 문항 id 별로 묶어 돌려준다. */
  async findStructure(db: DbExecutor, surveyId: number) {
    const questionRows = await db
      .select()
      .from(questions)
      .where(eq(questions.surveyId, surveyId))
      .orderBy(asc(questions.position));
    const optionRows = await db
      .select({ option: questionOptions })
      .from(questionOptions)
      .innerJoin(questions, eq(questions.id, questionOptions.questionId))
      .where(eq(questions.surveyId, surveyId))
      .orderBy(asc(questionOptions.questionId), asc(questionOptions.position));

    const optionsByQuestion = new Map<number, OptionRow[]>();
    for (const { option } of optionRows) {
      const list = optionsByQuestion.get(option.questionId) ?? [];
      list.push(option);
      optionsByQuestion.set(option.questionId, list);
    }
    return { questionRows, optionsByQuestion };
  }

  async insertSurvey(
    tx: DbExecutor,
    values: { title: string; description: string; createdBy: number },
  ): Promise<SurveyRow> {
    const [row] = await tx.insert(surveys).values({ ...values, status: 'draft' }).returning();
    if (!row) throw new Error('설문 INSERT 결과가 없습니다');
    return row;
  }

  /**
   * 문항·보기를 배열 순서대로 저장한다(position = index + 1). 쿼리 2번:
   * 문항을 한 번에 INSERT 하고 RETURNING 의 position 으로 id 를 매칭한 뒤, 보기를 한 번에 INSERT 한다.
   */
  async insertStructure(tx: DbExecutor, surveyId: number, input: readonly QuestionInput[]): Promise<void> {
    const inserted = await tx
      .insert(questions)
      .values(
        input.map((q, index) => ({
          surveyId,
          type: q.type,
          title: q.title,
          required: q.required,
          position: index + 1,
        })),
      )
      .returning({ id: questions.id, position: questions.position });

    const idByPosition = new Map(inserted.map((row) => [row.position, row.id]));
    const optionValues = input.flatMap((q, index) => {
      if (q.type !== 'single_choice' && q.type !== 'multiple_choice') return [];
      const questionId = idByPosition.get(index + 1);
      if (questionId === undefined) throw new Error(`문항 ${index + 1} 의 id 를 찾지 못했습니다`);
      return q.options.map((o, optionIndex) => ({ questionId, label: o.label, position: optionIndex + 1 }));
    });
    if (optionValues.length > 0) await tx.insert(questionOptions).values(optionValues);
  }

  /** 보기는 questions → question_options ON DELETE CASCADE 로 함께 지워진다. */
  async deleteQuestions(tx: DbExecutor, surveyId: number): Promise<void> {
    await tx.delete(questions).where(eq(questions.surveyId, surveyId));
  }

  async updateSurvey(
    tx: DbExecutor,
    id: number,
    patch: { title?: string; description?: string; status?: SurveyStatus },
  ): Promise<void> {
    // updatedAt 은 스키마의 $onUpdate 로 갱신된다. 구조만 바뀐 경우에도 수정일을 올리려고 빈 patch 를 허용한다.
    await tx
      .update(surveys)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(surveys.id, id));
  }
}
