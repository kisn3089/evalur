import { describe, expect, it } from 'vitest';
import { matchAnswers, type StructureQuestion } from './answer-matcher.js';

const questions: StructureQuestion[] = [
  { id: 1, type: 'single_choice', title: '단일', required: true, optionIds: [10, 11] },
  { id: 2, type: 'multiple_choice', title: '다중', required: false, optionIds: [20, 21, 22] },
  { id: 3, type: 'scale', title: '척도', required: true, optionIds: [] },
  { id: 4, type: 'text', title: '주관식', required: false, optionIds: [] },
];

const valid = [
  { type: 'single_choice', questionId: 1, optionId: 11 },
  { type: 'scale', questionId: 3, value: 4 },
] as const;

describe('matchAnswers (SPEC 3.4)', () => {
  it('필수 문항만 답해도 통과하고, 유형별로 저장할 행을 만든다', () => {
    const result = matchAnswers(questions, [
      ...valid,
      { type: 'multiple_choice', questionId: 2, optionIds: [20, 22] },
      { type: 'text', questionId: 4, text: '좋아요' },
    ]);
    expect(result).toEqual({
      ok: true,
      rows: [
        { questionId: 1, optionId: 11 },
        { questionId: 3, scaleValue: 4 },
        { questionId: 2, optionId: 20 },
        { questionId: 2, optionId: 22 },
        { questionId: 4, textValue: '좋아요' },
      ],
    });
  });

  it('1) 같은 문항 중복', () => {
    const result = matchAnswers(questions, [...valid, { type: 'scale', questionId: 3, value: 1 }]);
    expect(result).toEqual({ ok: false, details: { 'answers.3': ['같은 문항에 응답이 두 번 들어왔습니다.'] } });
  });

  it('2) 이 설문에 없는 문항', () => {
    const result = matchAnswers(questions, [...valid, { type: 'text', questionId: 99, text: 'x' }]);
    expect(result).toEqual({ ok: false, details: { 'answers.99': ['이 설문에 없는 문항입니다.'] } });
  });

  it('3) 유형 불일치 (척도 문항에 주관식 응답)', () => {
    const result = matchAnswers(questions, [valid[0], { type: 'text', questionId: 3, text: '5' }]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // 잘못된 응답이 있는 문항에는 "필수 문항" 메시지를 겹쳐 붙이지 않는다 (문항당 원인 하나)
    expect(result.details['answers.3']).toEqual(['문항 유형과 응답 형식이 맞지 않습니다.']);
  });

  it('4) 다른 문항의 보기, 같은 보기 두 번', () => {
    expect(matchAnswers(questions, [{ type: 'single_choice', questionId: 1, optionId: 20 }, valid[1]])).toEqual({
      ok: false,
      details: { 'answers.1': ['이 문항의 보기가 아닙니다.'] },
    });
    expect(matchAnswers(questions, [...valid, { type: 'multiple_choice', questionId: 2, optionIds: [21, 21] }])).toEqual({
      ok: false,
      details: { 'answers.2': ['같은 보기를 두 번 고를 수 없습니다.'] },
    });
  });

  it('5) 필수 문항 누락', () => {
    expect(matchAnswers(questions, [])).toEqual({
      ok: false,
      details: { 'answers.1': ['필수 문항입니다.'], 'answers.3': ['필수 문항입니다.'] },
    });
  });

  it('에러를 모두 모아서 돌려준다', () => {
    const result = matchAnswers(questions, [{ type: 'text', questionId: 99, text: 'x' }]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.details).sort()).toEqual(['answers.1', 'answers.3', 'answers.99']);
  });
});
