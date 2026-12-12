import { describe, expect, it } from 'vitest';
import { surveyStatsSchema } from './stats.js';

describe('surveyStatsSchema', () => {
  it('응답이 없는 설문 결과를 허용한다', () => {
    const parsed = surveyStatsSchema.parse({ surveyId: 1, totalResponses: 0, overallScaleAverage: null, questions: [] });
    expect(parsed.questions).toHaveLength(0);
  });

  it('count 가 문자열(bigint 미캐스팅)이면 거부한다', () => {
    const result = surveyStatsSchema.safeParse({
      surveyId: 1,
      totalResponses: '3',
      overallScaleAverage: null,
      questions: [],
    });
    expect(result.success).toBe(false);
  });
});
