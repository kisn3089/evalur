import type { AnswerInput, Question, ResponseSubmitInput } from '@survey/shared';

/** 문항 하나의 입력 중인 값. 아직 답하지 않은 상태(null, 빈 배열, 빈 문자열)를 표현할 수 있다. */
export type AnswerDraft =
  | { type: 'single_choice'; optionId: number | null }
  | { type: 'multiple_choice'; optionIds: number[] }
  | { type: 'text'; text: string }
  | { type: 'scale'; value: number | null };

/** questionId → 입력 값 */
export type RespondState = Record<number, AnswerDraft>;

export function emptyDraft(question: Question): AnswerDraft {
  switch (question.type) {
    case 'single_choice':
      return { type: 'single_choice', optionId: null };
    case 'multiple_choice':
      return { type: 'multiple_choice', optionIds: [] };
    case 'text':
      return { type: 'text', text: '' };
    case 'scale':
      return { type: 'scale', value: null };
  }
}

export const initialRespondState = (questions: readonly Question[]): RespondState =>
  Object.fromEntries(questions.map((q) => [q.id, emptyDraft(q)]));

/** 입력 값 → API 응답 하나. 답하지 않았으면 null (요청에서 빼서 보낸다). */
function toAnswer(questionId: number, draft: AnswerDraft): AnswerInput | null {
  switch (draft.type) {
    case 'single_choice':
      return draft.optionId === null ? null : { type: draft.type, questionId, optionId: draft.optionId };
    case 'multiple_choice':
      return draft.optionIds.length === 0 ? null : { type: draft.type, questionId, optionIds: draft.optionIds };
    case 'text':
      return draft.text.trim() === '' ? null : { type: draft.type, questionId, text: draft.text };
    case 'scale':
      return draft.value === null ? null : { type: draft.type, questionId, value: draft.value };
  }
}

/**
 * 제출 본문을 만든다. 답하지 않은 선택 문항은 빼고(빈 값은 서버에서 형식 오류),
 * 답하지 않은 필수 문항은 missing 으로 돌려 화면에서 먼저 표시한다.
 */
export function toSubmitBody(
  questions: readonly Question[],
  state: RespondState,
): { body: ResponseSubmitInput; missing: number[] } {
  const answers: AnswerInput[] = [];
  const missing: number[] = [];
  for (const question of questions) {
    const draft = state[question.id] ?? emptyDraft(question);
    const answer = toAnswer(question.id, draft);
    if (answer) answers.push(answer);
    else if (question.required) missing.push(question.id);
  }
  return { body: { answers }, missing };
}
