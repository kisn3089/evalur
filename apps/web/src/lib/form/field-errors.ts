import type { ErrorDetails } from '@survey/shared';
import type { z } from 'zod';

/** 필드 경로("questions.0.options.1.label") → 첫 번째 메시지 */
export type FieldErrors = Record<string, string>;

/** Zod issue 목록(화면 검증)을 필드 에러로. 서버 details 와 같은 경로 형식을 쓴다. */
export function fieldErrorsFromIssues(issues: readonly z.core.$ZodIssue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const path = issue.path.map(String).join('.') || '_root';
    errors[path] ??= issue.message;
  }
  return errors;
}

/** 서버 에러 details(경로 → 메시지 목록)를 필드 에러로 */
export function fieldErrorsFromDetails(details: ErrorDetails | undefined): FieldErrors {
  const errors: FieldErrors = {};
  for (const [path, messages] of Object.entries(details ?? {})) {
    if (messages[0]) errors[path] = messages[0];
  }
  return errors;
}

/** Astryx 입력 컴포넌트의 status prop 형식 */
export const errorStatus = (message: string | undefined) => (message ? { type: 'error' as const, message } : undefined);
