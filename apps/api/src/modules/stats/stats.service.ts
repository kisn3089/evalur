import { Inject, Injectable } from '@nestjs/common';
import type { SurveyStats, TextAnswerPage } from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { StatsRepository } from './stats.repository.js';

@Injectable()
export class StatsService {
  constructor(@Inject(StatsRepository) private readonly repo: StatsRepository) {}

  /** F-STAT-1: 집계는 저장 프로시저가 한다. 서비스는 호출만. */
  getSurveyStats(surveyId: number): Promise<SurveyStats> {
    return this.repo.getSurveyStats(surveyId);
  }

  /** F-STAT-3: 주관식 원문 페이지 */
  async getTextAnswers(questionId: number, cursor: number | undefined, limit: number): Promise<TextAnswerPage> {
    const question = await this.repo.findQuestion(questionId);
    if (!question) throw new AppException('NOT_FOUND', { message: '문항을 찾을 수 없습니다.' });
    if (question.type !== 'text') {
      throw new AppException('VALIDATION_FAILED', { message: '주관식 문항만 원문을 볼 수 있습니다.' });
    }
    const { rows, total } = await this.repo.textAnswers(questionId, cursor, limit);
    const page = rows.slice(0, limit);
    return {
      items: page.flatMap((r) => (r.text === null ? [] : [{ id: r.id, text: r.text, submittedAt: r.submittedAt.toISOString() }])),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      total,
    };
  }
}
