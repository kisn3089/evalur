import { z } from 'zod';

/** 에러 코드 목록. 값·상태 코드는 docs/SPEC.md 4장이 기준이다. */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'INVALID_ANSWER',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
  'SURVEY_LOCKED',
  'INVALID_STATUS_TRANSITION',
  'ALREADY_RESPONDED',
  'SURVEY_NOT_OPEN',
  'SURVEY_CHANGED',
  'EDIT_PLAN_INVALID',
  'CONFLICT',
  'LLM_FAILED',
  'LLM_DISABLED',
  'INTERNAL_ERROR',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** 코드별 HTTP 상태. 코드를 추가하면 여기서 누락이 컴파일 에러가 된다. */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  INVALID_ANSWER: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  SURVEY_LOCKED: 409,
  INVALID_STATUS_TRANSITION: 409,
  ALREADY_RESPONDED: 409,
  SURVEY_NOT_OPEN: 409,
  SURVEY_CHANGED: 409,
  EDIT_PLAN_INVALID: 422,
  CONFLICT: 409,
  LLM_FAILED: 502,
  LLM_DISABLED: 503,
  INTERNAL_ERROR: 500,
} as const satisfies Record<ErrorCode, number>;

/** 코드별 기본 메시지. 사용자에게 그대로 보여 줄 수 있는 한국어 한 문장이어야 한다. */
export const ERROR_MESSAGES = {
  VALIDATION_FAILED: '입력한 내용을 확인해 주세요.',
  INVALID_ANSWER: '응답 내용을 확인해 주세요.',
  UNAUTHENTICATED: '로그인 정보가 없거나 만료되었습니다. 다시 로그인해 주세요.',
  INVALID_CREDENTIALS: '이메일 또는 비밀번호가 올바르지 않습니다.',
  FORBIDDEN: '이 작업을 할 권한이 없습니다.',
  NOT_FOUND: '요청한 대상을 찾을 수 없습니다.',
  PAYLOAD_TOO_LARGE: '요청 본문이 너무 큽니다. 크기를 줄여 다시 시도해 주세요.',
  SURVEY_LOCKED: '응답이 있는 설문은 문항 구조를 수정할 수 없습니다.',
  INVALID_STATUS_TRANSITION: '현재 상태에서는 그 상태로 바꿀 수 없습니다.',
  ALREADY_RESPONDED: '이미 응답한 설문입니다.',
  SURVEY_NOT_OPEN: '지금은 응답할 수 없는 설문입니다.',
  SURVEY_CHANGED: '설문이 그 사이 바뀌었습니다. 다시 요청해 주세요.',
  EDIT_PLAN_INVALID: '변경안을 지금 설문에 적용할 수 없습니다. 다시 요청해 주세요.',
  CONFLICT: '다른 데이터와 충돌했습니다. 새로고침한 뒤 다시 시도해 주세요.',
  LLM_FAILED: '요약을 만들지 못했습니다. 잠시 후 다시 시도해 주세요.',
  LLM_DISABLED: 'LLM API 키가 설정되지 않아 요약 기능을 사용할 수 없습니다.',
  INTERNAL_ERROR: '일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
} as const satisfies Record<ErrorCode, string>;

/** 필드 경로("questions.0.title", "answers.3") → 메시지 목록 */
export const errorDetailsSchema = z.record(z.string(), z.array(z.string()));
export type ErrorDetails = z.infer<typeof errorDetailsSchema>;

export const apiErrorSchema = z.object({
  status: z.number().int(),
  code: errorCodeSchema,
  message: z.string(),
  details: errorDetailsSchema.optional(),
  path: z.string(),
  timestamp: z.string(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
