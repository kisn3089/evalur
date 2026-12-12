import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import type { Database, DbExecutor } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { answers, questionOptions, questions, responses, surveys } from '../../db/schema.js';
import type { AnswerRow, StructureQuestion } from './answer-matcher.js';

@Injectable()
export class ResponsesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /**
   * 설문 행 공유 잠금(SELECT … FOR SHARE). 구조 교체(FOR UPDATE)와 순서가 정해져,
   * 이 트랜잭션이 끝날 때까지 문항 구조가 바뀌지 않는다. 제출끼리는 서로 막지 않는다.
   */
  async lockSurveyForShare(tx: DbExecutor, id: number) {
    const [row] = await tx
      .select({ id: surveys.id, status: surveys.status })
      .from(surveys)
      .where(eq(surveys.id, id))
      .for('share');
    return row ?? null;
  }

  /** 대조용 구조: 문항과 그 보기 id 목록 */
  async findStructure(tx: DbExecutor, surveyId: number): Promise<StructureQuestion[]> {
    const rows = await tx
      .select({
        id: questions.id,
        type: questions.type,
        title: questions.title,
        required: questions.required,
        optionId: questionOptions.id,
      })
      .from(questions)
      .leftJoin(questionOptions, eq(questionOptions.questionId, questions.id))
      .where(eq(questions.surveyId, surveyId))
      .orderBy(asc(questions.position), asc(questionOptions.position));

    const byId = new Map<number, StructureQuestion & { optionIds: number[] }>();
    for (const row of rows) {
      const q = byId.get(row.id) ?? { id: row.id, type: row.type, title: row.title, required: row.required, optionIds: [] };
      if (row.optionId !== null) q.optionIds.push(row.optionId);
      byId.set(row.id, q);
    }
    return [...byId.values()];
  }

  /** UNIQUE(survey_id, user_id) 위반은 호출부가 ALREADY_RESPONDED 로 바꾼다 */
  async insertResponse(tx: DbExecutor, values: { surveyId: number; userId: number }) {
    const [row] = await tx
      .insert(responses)
      .values(values)
      .returning({ id: responses.id, submittedAt: responses.submittedAt });
    if (!row) throw new Error('응답 INSERT 결과가 없습니다');
    return row;
  }

  async insertAnswers(tx: DbExecutor, responseId: number, rows: readonly AnswerRow[]) {
    if (rows.length === 0) return;
    await tx.insert(answers).values(rows.map((row) => ({ responseId, ...row })));
  }
}
