import { type Question, responseSubmitSchema } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { initialRespondState, type RespondState, toSubmitBody } from './respond-state';

const questions: Question[] = [
  { id: 1, type: 'single_choice', title: '단일', required: true, position: 1, options: [
    { id: 10, label: 'A', position: 1 },
    { id: 11, label: 'B', position: 2 },
  ] },
  { id: 2, type: 'multiple_choice', title: '다중', required: false, position: 2, options: [
    { id: 20, label: 'x', position: 1 },
    { id: 21, label: 'y', position: 2 },
  ] },
  { id: 3, type: 'scale', title: '척도', required: true, position: 3, options: [] },
  { id: 4, type: 'text', title: '주관식', required: false, position: 4, options: [] },
];

describe('toSubmitBody', () => {
  it('아무것도 답하지 않으면 필수 문항(1, 3)만 missing, 본문은 빈 배열', () => {
    expect(toSubmitBody(questions, initialRespondState(questions))).toEqual({ body: { answers: [] }, missing: [1, 3] });
  });

  it('답하지 않은 선택 문항과 공백뿐인 주관식은 본문에서 뺀다', () => {
    const state: RespondState = {
      ...initialRespondState(questions),
      1: { type: 'single_choice', optionId: 11 },
      3: { type: 'scale', value: 5 },
      4: { type: 'text', text: '   ' },
    };
    const { body, missing } = toSubmitBody(questions, state);
    expect(missing).toEqual([]);
    expect(body.answers.map((a) => a.questionId)).toEqual([1, 3]);
  });

  it('모두 답한 본문은 shared responseSubmitSchema 를 통과한다', () => {
    const state: RespondState = {
      1: { type: 'single_choice', optionId: 10 },
      2: { type: 'multiple_choice', optionIds: [20, 21] },
      3: { type: 'scale', value: 3 },
      4: { type: 'text', text: '좋았어요' },
    };
    const { body, missing } = toSubmitBody(questions, state);
    expect(missing).toEqual([]);
    expect(responseSubmitSchema.parse(body).answers).toHaveLength(4);
  });
});
