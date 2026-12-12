import type { EditOperation } from '@survey/shared';
import { isStructuralOperation } from './edit-plan.js';

/*
 * 정책 검사 L4 (docs/ASSISTANT_DESIGN.md 4장 P1, P6). 순수 함수.
 * 위반은 재시도하지 않고 서버 고정 문구로 거절한다 — 같은 요청이면 모델이 다시 같은 계획을 낼 가능성이 높다.
 */

export type PolicyViolation = 'locked' | 'generate_text';

const WRAPPING_QUOTES = /^['"“”‘’「」『』]+|['"“”‘’「」『』]+$/g;

/** NFC → 앞뒤 공백 제거 → 연속 공백 하나로 → 감싼 따옴표 제거 */
export function normalizeText(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').replace(WRAPPING_QUOTES, '').trim();
}

/** 계획이 새로 넣는 문구. 빈 설명("설명 지워줘")은 지어낸 문구가 아니므로 제외한다. */
export function newTexts(operation: EditOperation): string[] {
  switch (operation.op) {
    case 'meta.update':
      return [operation.title, operation.description].flatMap((t) => (t ? [t] : []));
    case 'question.update':
      return operation.title ? [operation.title] : [];
    case 'question.changeType':
      return operation.options ?? [];
    case 'question.add':
      return [operation.title, ...(operation.options ?? [])];
    case 'option.add':
    case 'option.update':
      return [operation.label];
    case 'question.delete':
    case 'question.move':
    case 'option.delete':
      return [];
    default:
      return operation satisfies never;
  }
}

/** 새 문구가 모두 이번 요청 안에 그대로 있는지 (P6). history 는 근거로 인정하지 않는다. */
export function findUngroundedTexts(operations: readonly EditOperation[], request: string): string[] {
  const haystack = request.normalize('NFC').replace(/\s+/g, ' ');
  return operations.flatMap(newTexts).filter((text) => {
    const needle = normalizeText(text);
    return needle.length > 0 && !haystack.includes(needle);
  });
}

export function checkPolicy(input: { operations: readonly EditOperation[]; isLocked: boolean; request: string }): PolicyViolation | null {
  if (input.isLocked && input.operations.some(isStructuralOperation)) return 'locked';
  if (findUngroundedTexts(input.operations, input.request).length > 0) return 'generate_text';
  return null;
}
