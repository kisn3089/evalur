import { Inject, Injectable } from '@nestjs/common';
import type { LlmProvider } from '@survey/shared';
import { and, count, desc, eq, isNotNull } from 'drizzle-orm';
import { LLM_MAX_ANSWERS } from '../../config/constants.js';
import type { Database } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { answers, questions, responses, surveys, textSummaries } from '../../db/schema.js';

@Injectable()
export class SummariesRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async surveyExists(id: number): Promise<boolean> {
    const [row] = await this.db.select({ id: surveys.id }).from(surveys).where(eq(surveys.id, id));
    return row !== undefined;
  }

  async findQuestion(id: number) {
    const [row] = await this.db
      .select({ id: questions.id, type: questions.type, title: questions.title })
      .from(questions)
      .where(eq(questions.id, id));
    return row ?? null;
  }

  async countTextAnswers(questionId: number): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(answers)
      .where(and(eq(answers.questionId, questionId), isNotNull(answers.textValue)));
    return row?.n ?? 0;
  }

  /** 최신 응답부터 최대 LLM_MAX_ANSWERS 건 */
  async latestTextAnswers(questionId: number): Promise<string[]> {
    const rows = await this.db
      .select({ text: answers.textValue })
      .from(answers)
      .innerJoin(responses, eq(responses.id, answers.responseId))
      .where(and(eq(answers.questionId, questionId), isNotNull(answers.textValue)))
      .orderBy(desc(responses.submittedAt), desc(answers.id))
      .limit(LLM_MAX_ANSWERS);
    return rows.flatMap((r) => (r.text === null ? [] : [r.text]));
  }

  async upsertSummary(values: {
    questionId: number;
    summary: string;
    provider: LlmProvider;
    model: string;
    answerCount: number;
  }) {
    const now = new Date();
    const [row] = await this.db
      .insert(textSummaries)
      .values({ ...values, createdAt: now })
      .onConflictDoUpdate({
        target: textSummaries.questionId,
        set: { summary: values.summary, provider: values.provider, model: values.model, answerCount: values.answerCount, createdAt: now },
      })
      .returning();
    if (!row) throw new Error('요약 저장 결과가 없습니다');
    return row;
  }

  /** 설문의 저장된 요약 + 문항별 현재 주관식 응답 수 (GROUP BY 서브쿼리 + LEFT JOIN) */
  listForSurvey(surveyId: number) {
    const currentCounts = this.db
      .select({ questionId: answers.questionId, n: count().as('current_count') })
      .from(answers)
      .where(isNotNull(answers.textValue))
      .groupBy(answers.questionId)
      .as('cc');
    return this.db
      .select({ summary: textSummaries, currentCount: currentCounts.n })
      .from(textSummaries)
      .innerJoin(questions, eq(questions.id, textSummaries.questionId))
      .leftJoin(currentCounts, eq(currentCounts.questionId, textSummaries.questionId))
      .where(eq(questions.surveyId, surveyId))
      .orderBy(questions.position);
  }
}
