import type { SurveyStatus } from '@survey/shared';
import { Token } from '@astryxdesign/core/Token';

export const SURVEY_STATUS_LABELS: Record<SurveyStatus, string> = {
  draft: '작성 중',
  published: '진행 중',
  closed: '마감',
};

const COLORS = { draft: 'gray', published: 'green', closed: 'orange' } as const satisfies Record<SurveyStatus, string>;

/** 상태 표시는 Token (Badge 는 숫자 전용) */
export function SurveyStatusToken({ status, size = 'sm' }: { status: SurveyStatus; size?: 'sm' | 'md' }) {
  return <Token label={SURVEY_STATUS_LABELS[status]} color={COLORS[status]} size={size} />;
}
