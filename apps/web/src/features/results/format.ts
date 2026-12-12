import type { QuestionStat, SurveyStats } from '@survey/shared';

/** 보기 한 줄의 값 표시: "2명 · 66.7%" */
export const formatOptionValue = (count: number, ratio: number) => `${count}명 · ${ratio.toFixed(1)}%`;

/** 척도 분포 막대의 최댓값. 응답이 0건이면 0/0 이 되지 않도록 1 */
export const scaleBarMax = (stat: QuestionStat) => Math.max(stat.answeredCount, 1);

/** 상단 지표: 모든 척도 문항 응답의 평균 (sp_survey_stats 가 계산, 척도 응답이 없으면 null) */
export const headlineAverage = (stats: SurveyStats): number | null => stats.overallScaleAverage;

/** 문항 응답률: 그 문항에 답한 응답 / 전체 응답 */
export function answerRate(stat: QuestionStat, totalResponses: number): number {
  return totalResponses === 0 ? 0 : Math.round((stat.answeredCount / totalResponses) * 1000) / 10;
}
