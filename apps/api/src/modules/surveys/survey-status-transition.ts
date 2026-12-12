import type { SurveyStatus } from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';

/** 허용 전이표 (docs/SPEC.md 3.2). 같은 상태로의 요청은 표와 무관하게 변화 없음으로 처리한다. */
export const ALLOWED_TRANSITIONS: Record<SurveyStatus, readonly SurveyStatus[]> = {
  draft: ['published'],
  published: ['draft', 'closed'],
  closed: ['published'],
};

export type TransitionContext = {
  from: SurveyStatus;
  to: SurveyStatus;
  questionCount: number;
  responseCount: number;
};

export type TransitionRejection = 'NOT_ALLOWED' | 'NO_QUESTIONS' | 'HAS_RESPONSES';

const REJECTION_MESSAGES: Record<TransitionRejection, string> = {
  NOT_ALLOWED: '이 상태로는 바로 바꿀 수 없습니다.',
  NO_QUESTIONS: '문항이 1개 이상 있어야 발행할 수 있습니다.',
  HAS_RESPONSES: '응답이 있는 설문은 작성 중으로 되돌릴 수 없습니다.',
};

/** 전이 가능 여부만 판정한다(부수 효과 없음). null 이면 허용. */
export function checkSurveyStatusTransition(ctx: TransitionContext): TransitionRejection | null {
  if (ctx.from === ctx.to) return null;
  if (!ALLOWED_TRANSITIONS[ctx.from].includes(ctx.to)) return 'NOT_ALLOWED';
  if (ctx.to === 'published' && ctx.questionCount === 0) return 'NO_QUESTIONS';
  if (ctx.to === 'draft' && ctx.responseCount > 0) return 'HAS_RESPONSES';
  return null;
}

/** 허용되지 않으면 409 INVALID_STATUS_TRANSITION (details.status 에 사유) */
export function assertSurveyStatusTransition(ctx: TransitionContext): void {
  const rejection = checkSurveyStatusTransition(ctx);
  if (!rejection) return;
  const message = REJECTION_MESSAGES[rejection];
  throw new AppException('INVALID_STATUS_TRANSITION', {
    message,
    details: { status: [`${ctx.from} → ${ctx.to}: ${message}`] },
  });
}
