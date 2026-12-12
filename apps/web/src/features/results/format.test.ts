import type { QuestionStat, SurveyStats } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { answerRate, formatOptionValue, headlineAverage, scaleBarMax } from './format';

const base: QuestionStat = {
  questionId: 1,
  title: 'q',
  type: 'scale',
  position: 1,
  answeredCount: 0,
  options: null,
  scale: { average: null, distribution: [] },
  textCount: null,
};

describe('results format', () => {
  it('보기 값 표시', () => {
    expect(formatOptionValue(2, 66.7)).toBe('2명 · 66.7%');
    expect(formatOptionValue(0, 0)).toBe('0명 · 0.0%');
  });

  it('응답 0건이면 막대 최댓값 1, 응답률 0', () => {
    expect(scaleBarMax(base)).toBe(1);
    expect(answerRate(base, 0)).toBe(0);
    expect(answerRate({ ...base, answeredCount: 2 }, 3)).toBe(66.7);
  });

  it('상단 평균은 프로시저의 척도 전체 평균을 그대로 쓴다', () => {
    const stats: SurveyStats = { surveyId: 1, totalResponses: 3, overallScaleAverage: 3.8, questions: [base] };
    expect(headlineAverage(stats)).toBe(3.8);
    expect(headlineAverage({ ...stats, overallScaleAverage: null })).toBeNull();
  });
});
