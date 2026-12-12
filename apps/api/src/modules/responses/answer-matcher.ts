import type { AnswerInput, ErrorDetails, QuestionType } from '@survey/shared';

/** 대조에 필요한 설문 구조 (DB 에서 읽은 문항과 그 보기 id) */
export type StructureQuestion = {
  id: number;
  type: QuestionType;
  title: string;
  required: boolean;
  optionIds: readonly number[];
};

/** answers 테이블에 저장할 행. 값 컬럼은 정확히 하나만 채운다(DB CHECK 와 같은 규칙). */
export type AnswerRow =
  | { questionId: number; optionId: number }
  | { questionId: number; textValue: string }
  | { questionId: number; scaleValue: number };

export type MatchResult = { ok: true; rows: AnswerRow[] } | { ok: false; details: ErrorDetails };

const detailKey = (questionId: number) => `answers.${questionId}`;

/**
 * 응답을 설문 구조와 대조한다 (docs/SPEC.md 3.4). 부수 효과 없는 순수 함수.
 * 1) 같은 문항 중복  2) 이 설문에 없는 문항  3) 유형 불일치  4) 그 문항의 보기가 아님·보기 중복  5) 필수 문항 누락
 * 에러를 모두 모아 한 번에 돌려준다 → 화면이 해당 문항들에 한꺼번에 표시할 수 있다.
 */
export function matchAnswers(questions: readonly StructureQuestion[], answers: readonly AnswerInput[]): MatchResult {
  const details: ErrorDetails = {};
  const add = (questionId: number, message: string) => {
    (details[detailKey(questionId)] ??= []).push(message);
  };

  const byId = new Map(questions.map((q) => [q.id, q]));
  const answered = new Set<number>();
  const rows: AnswerRow[] = [];

  for (const answer of answers) {
    if (answered.has(answer.questionId)) {
      add(answer.questionId, '같은 문항에 응답이 두 번 들어왔습니다.');
      continue;
    }
    answered.add(answer.questionId);

    const question = byId.get(answer.questionId);
    if (!question) {
      add(answer.questionId, '이 설문에 없는 문항입니다.');
      continue;
    }
    if (question.type !== answer.type) {
      add(answer.questionId, '문항 유형과 응답 형식이 맞지 않습니다.');
      continue;
    }

    switch (answer.type) {
      case 'single_choice':
        if (!question.optionIds.includes(answer.optionId)) {
          add(answer.questionId, '이 문항의 보기가 아닙니다.');
        } else {
          rows.push({ questionId: answer.questionId, optionId: answer.optionId });
        }
        break;
      case 'multiple_choice': {
        const unique = new Set(answer.optionIds);
        if (unique.size !== answer.optionIds.length) {
          add(answer.questionId, '같은 보기를 두 번 고를 수 없습니다.');
        } else if (answer.optionIds.some((id) => !question.optionIds.includes(id))) {
          add(answer.questionId, '이 문항의 보기가 아닙니다.');
        } else {
          for (const optionId of answer.optionIds) rows.push({ questionId: answer.questionId, optionId });
        }
        break;
      }
      case 'text':
        rows.push({ questionId: answer.questionId, textValue: answer.text });
        break;
      case 'scale':
        rows.push({ questionId: answer.questionId, scaleValue: answer.value });
        break;
    }
  }

  for (const question of questions) {
    if (question.required && !answered.has(question.id)) add(question.id, '필수 문항입니다.');
  }

  return Object.keys(details).length > 0 ? { ok: false, details } : { ok: true, rows };
}
