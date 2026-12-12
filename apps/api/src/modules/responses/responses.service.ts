import { Inject, Injectable } from '@nestjs/common';
import type { AnswerInput, ResponseSubmitResult, SessionUser } from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { isPgError, PG } from '../../db/pg-errors.js';
import { matchAnswers } from './answer-matcher.js';
import { ResponsesRepository } from './responses.repository.js';

/** responses UNIQUE(survey_id, user_id) — 1인 1응답을 DB 가 최종 보장 */
const ONE_RESPONSE_PER_USER = 'responses_survey_user_uq';

@Injectable()
export class ResponsesService {
  constructor(@Inject(ResponsesRepository) private readonly repo: ResponsesRepository) {}

  /**
   * F-RSP-2·3 (docs/SPEC.md 3.5)
   * 설문 행 FOR SHARE → 없거나 draft 면 404 → published 아니면 409 → 구조 대조 → responses·answers INSERT.
   * 중복 응답은 미리 조회하지 않고 UNIQUE 제약 위반으로 판정한다 → 동시에 두 번 눌러도 1건만 저장.
   */
  async submit(surveyId: number, user: SessionUser, answers: readonly AnswerInput[]): Promise<ResponseSubmitResult> {
    try {
      return await this.repo.transaction(async (tx) => {
        const survey = await this.repo.lockSurveyForShare(tx, surveyId);
        if (!survey || survey.status === 'draft') {
          throw new AppException('NOT_FOUND', { message: '설문을 찾을 수 없습니다.' });
        }
        if (survey.status !== 'published') throw new AppException('SURVEY_NOT_OPEN');

        const matched = matchAnswers(await this.repo.findStructure(tx, surveyId), answers);
        if (!matched.ok) throw new AppException('INVALID_ANSWER', { details: matched.details });

        const response = await this.repo.insertResponse(tx, { surveyId, userId: user.id });
        await this.repo.insertAnswers(tx, response.id, matched.rows);
        return { responseId: response.id, submittedAt: response.submittedAt.toISOString() };
      });
    } catch (error) {
      if (isPgError(error, PG.UNIQUE_VIOLATION, ONE_RESPONSE_PER_USER)) throw new AppException('ALREADY_RESPONDED');
      throw error;
    }
  }
}
