import { Inject, Injectable } from '@nestjs/common';
import { type SurveyStats, surveyStatsSchema } from '@survey/shared';
import { and, count, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { AppException } from '../../common/errors/app.exception.js';
import type { Database } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { isPgError, PG } from '../../db/pg-errors.js';
import { answers, questions, responses } from '../../db/schema.js';

@Injectable()
export class StatsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * 저장 프로시저 sp_survey_stats 호출 (docs/SPEC.md 3.6).
   * CALL 의 INOUT 파라미터는 결과 행 하나(컬럼명 = 파라미터명)로 돌아온다. 결과는 shared 계약으로 검증한다.
   * 파라미터는 sql 템플릿 바인딩 → SQL 인젝션 불가.
   */
  async getSurveyStats(surveyId: number): Promise<SurveyStats> {
    try {
      const result = await this.db.execute<{ p_result: unknown }>(sql`CALL sp_survey_stats(${surveyId}::int, NULL)`);
      return surveyStatsSchema.parse(result.rows[0]?.p_result);
    } catch (error) {
      // 프로시저가 없는 설문에 RAISE … ERRCODE 'P0002'
      if (isPgError(error, PG.NO_DATA_FOUND)) throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
      throw error;
    }
  }

  async findQuestion(id: number) {
    const [row] = await this.db
      .select({ id: questions.id, type: questions.type })
      .from(questions)
      .where(eq(questions.id, id));
    return row ?? null;
  }

  /** 주관식 원문: 최신순(answers.id 내림차순) 커서 페이지. limit + 1 건을 읽어 다음 페이지 여부를 판단한다. */
  async textAnswers(questionId: number, cursor: number | undefined, limit: number) {
    const base = and(eq(answers.questionId, questionId), isNotNull(answers.textValue));
    const rows = await this.db
      .select({ id: answers.id, text: answers.textValue, submittedAt: responses.submittedAt })
      .from(answers)
      .innerJoin(responses, eq(responses.id, answers.responseId))
      .where(cursor === undefined ? base : and(base, lt(answers.id, cursor)))
      .orderBy(desc(answers.id))
      .limit(limit + 1);
    const [totalRow] = await this.db.select({ n: count() }).from(answers).where(base);
    return { rows, total: totalRow?.n ?? 0 };
  }
}
