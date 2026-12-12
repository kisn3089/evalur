import type { EditChange } from '@survey/shared';
import { QUESTION_TYPE_LABELS } from '@/features/survey-editor/editor-state';

/*
 * 변경안 diff 의 표시 문구. 서버는 값(enum·boolean·번호)만 보내고 문구는 web 이 정한다 (ASSISTANT_DESIGN 7.1).
 * 위치 번호는 변경 전(스냅샷) 번호다. 새 문항만 스냅샷 번호가 없어 "추가 후 N번째"로 적는다.
 */

export type ChangeTone = 'red' | 'green' | 'blue' | 'purple';

export type ChangeRow = {
  kindLabel: string;
  tone: ChangeTone;
  position: string;
  before: string;
  after: string;
};

const EMPTY = '—';
const quote = (text: string) => (text ? `「${text}」` : EMPTY);
const requiredLabel = (isRequired: boolean) => (isRequired ? '필수' : '선택');

export function describeChange(change: EditChange): ChangeRow {
  switch (change.kind) {
    case 'meta.title':
      return { kindLabel: '설문 제목', tone: 'blue', position: '설문', before: quote(change.before), after: quote(change.after) };
    case 'meta.description':
      return { kindLabel: '설문 설명', tone: 'blue', position: '설문', before: quote(change.before), after: quote(change.after) };
    case 'question.title':
      return {
        kindLabel: '문항 제목',
        tone: 'blue',
        position: `${change.question}번 문항`,
        before: quote(change.before),
        after: quote(change.after),
      };
    case 'question.required':
      return {
        kindLabel: '필수 여부',
        tone: 'blue',
        position: `${change.question}번 문항`,
        before: requiredLabel(change.before),
        after: requiredLabel(change.after),
      };
    case 'question.type':
      return {
        kindLabel: '유형 변경',
        tone: 'blue',
        position: `${change.question}번 문항`,
        before: QUESTION_TYPE_LABELS[change.before],
        after:
          change.addedOptions.length > 0
            ? `${QUESTION_TYPE_LABELS[change.after]} (보기: ${change.addedOptions.join(', ')})`
            : QUESTION_TYPE_LABELS[change.after],
      };
    case 'question.delete':
      return { kindLabel: '문항 삭제', tone: 'red', position: `${change.question}번 문항`, before: quote(change.title), after: EMPTY };
    case 'question.move':
      return {
        kindLabel: '순서 이동',
        tone: 'purple',
        position: `${change.question}번 문항`,
        before: `${change.question}번째`,
        after: `${change.to}번째`,
      };
    case 'question.add': {
      const detail = [QUESTION_TYPE_LABELS[change.type], requiredLabel(change.required)];
      if (change.options.length > 0) detail.push(`보기: ${change.options.join(', ')}`);
      return {
        kindLabel: '문항 추가',
        tone: 'green',
        position: `추가 후 ${change.to}번째`,
        before: EMPTY,
        after: `${quote(change.title)} (${detail.join(', ')})`,
      };
    }
    case 'option.add':
      return { kindLabel: '보기 추가', tone: 'green', position: `${change.question}번 문항`, before: EMPTY, after: quote(change.label) };
    case 'option.update':
      return {
        kindLabel: '보기 변경',
        tone: 'blue',
        position: `${change.question}번 문항 · ${change.option}번 보기`,
        before: quote(change.before),
        after: quote(change.after),
      };
    case 'option.delete':
      return {
        kindLabel: '보기 삭제',
        tone: 'red',
        position: `${change.question}번 문항 · ${change.option}번 보기`,
        before: quote(change.label),
        after: EMPTY,
      };
    default:
      return change satisfies never;
  }
}
