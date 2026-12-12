import { describe, expect, it } from 'vitest';
import '../index.js';
import { TEXT_ANSWER_MAX_LENGTH } from '../constants.js';
import { responseSubmitSchema } from './response.js';

const parse = (answers: unknown[]) => responseSubmitSchema.safeParse({ answers });

describe('responseSubmitSchema', () => {
  it('4가지 유형의 응답을 받는다', () => {
    const result = parse([
      { type: 'single_choice', questionId: 1, optionId: 10 },
      { type: 'multiple_choice', questionId: 2, optionIds: [20, 21] },
      { type: 'text', questionId: 3, text: '  좋았습니다 ' },
      { type: 'scale', questionId: 4, value: 5 },
    ]);
    expect(result.success).toBe(true);
    expect(result.data?.answers[2]).toEqual({ type: 'text', questionId: 3, text: '좋았습니다' });
  });

  it('빈 배열 응답은 허용(모든 문항이 선택 문항이면 아무것도 안 낼 수 있음)', () => {
    expect(parse([]).success).toBe(true);
  });

  it.each([
    ['다중 선택의 빈 배열', { type: 'multiple_choice', questionId: 1, optionIds: [] }],
    ['공백뿐인 주관식', { type: 'text', questionId: 1, text: '   ' }],
    ['너무 긴 주관식', { type: 'text', questionId: 1, text: 'x'.repeat(TEXT_ANSWER_MAX_LENGTH + 1) }],
    ['척도 0', { type: 'scale', questionId: 1, value: 0 }],
    ['척도 6', { type: 'scale', questionId: 1, value: 6 }],
    ['척도 소수', { type: 'scale', questionId: 1, value: 3.5 }],
    ['문자열 id', { type: 'single_choice', questionId: '1', optionId: 1 }],
  ])('%s 는 거부', (_, answer) => {
    expect(parse([answer]).success).toBe(false);
  });

  it('userId 같은 정의하지 않은 키는 버린다', () => {
    const parsed = responseSubmitSchema.parse({ answers: [], userId: 99 });
    expect(parsed).not.toHaveProperty('userId');
  });
});
