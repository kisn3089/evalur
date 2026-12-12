import { z } from 'zod';

/**
 * 값 목록은 여기서만 정의한다.
 * - api: Drizzle pgEnum(...) 이 이 배열을 그대로 사용 → DB enum 과 1:1
 * - web: 셀렉트 옵션·분기 처리에 사용
 */
export const ROLES = ['admin', 'respondent'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const SURVEY_STATUSES = ['draft', 'published', 'closed'] as const;
export const surveyStatusSchema = z.enum(SURVEY_STATUSES);
export type SurveyStatus = z.infer<typeof surveyStatusSchema>;

export const QUESTION_TYPES = ['single_choice', 'multiple_choice', 'text', 'scale'] as const;
export const questionTypeSchema = z.enum(QUESTION_TYPES);
export type QuestionType = z.infer<typeof questionTypeSchema>;

/** 선택형 문항 판별 (보기를 가지는 타입) */
export const CHOICE_QUESTION_TYPES = ['single_choice', 'multiple_choice'] as const satisfies readonly QuestionType[];
export const isChoiceQuestion = (type: QuestionType): type is (typeof CHOICE_QUESTION_TYPES)[number] =>
  (CHOICE_QUESTION_TYPES as readonly QuestionType[]).includes(type);

/** LLM Provider. 키는 api 환경변수로만 받고, 우선순위는 관리자 설정으로 바꾼다. */
export const LLM_PROVIDERS = ['claude', 'openai'] as const;
export const llmProviderSchema = z.enum(LLM_PROVIDERS);
export type LlmProvider = z.infer<typeof llmProviderSchema>;
