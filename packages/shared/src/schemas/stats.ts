import { z } from 'zod';
import { PAGE_SIZE_MAX, TEXT_ANSWERS_PAGE_SIZE } from '../constants.js';
import { questionTypeSchema } from '../enums.js';
import { isoDateTimeSchema } from './common.js';

/**
 * sp_survey_stats(p_survey_id, INOUT p_result jsonb) 의 출력 계약.
 * api 는 CALL 결과를 이 스키마로 parse 하고, web 은 이 타입으로 화면을 그린다.
 */
export const optionStatSchema = z.object({
  optionId: z.number().int(),
  label: z.string(),
  count: z.number().int(),
  /** 해당 문항 응답자 대비 % (다중 선택은 합이 100% 초과 가능) */
  ratio: z.number(),
});

export const scaleStatSchema = z.object({
  average: z.number().nullable(),
  distribution: z.array(z.object({ value: z.number().int(), count: z.number().int() })),
});

export const questionStatSchema = z.object({
  questionId: z.number().int(),
  title: z.string(),
  type: questionTypeSchema,
  position: z.number().int(),
  answeredCount: z.number().int(),
  options: z.array(optionStatSchema).nullable(),
  scale: scaleStatSchema.nullable(),
  textCount: z.number().int().nullable(),
});

export const surveyStatsSchema = z.object({
  surveyId: z.number().int(),
  totalResponses: z.number().int(),
  /** 모든 척도 문항 응답의 평균(응답 수 가중, 소수 둘째 자리). 척도 응답이 없으면 null */
  overallScaleAverage: z.number().nullable(),
  questions: z.array(questionStatSchema),
});

export type OptionStat = z.infer<typeof optionStatSchema>;
export type QuestionStat = z.infer<typeof questionStatSchema>;
export type SurveyStats = z.infer<typeof surveyStatsSchema>;

/* ───────────────────────── 주관식 원문 (GET /admin/questions/:id/text-answers) ───────────────────────── */

/** cursor = 이전 페이지 마지막 항목의 id. 최신 응답부터(id 내림차순) 내려간다. */
export const textAnswersQuerySchema = z.object({
  cursor: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(TEXT_ANSWERS_PAGE_SIZE),
});
export type TextAnswersQuery = z.input<typeof textAnswersQuerySchema>;

export const textAnswerSchema = z.object({
  id: z.number().int(),
  text: z.string(),
  submittedAt: isoDateTimeSchema,
});

export const textAnswerPageSchema = z.object({
  items: z.array(textAnswerSchema),
  /** 다음 페이지가 없으면 null */
  nextCursor: z.number().int().nullable(),
  total: z.number().int(),
});
export type TextAnswerPage = z.infer<typeof textAnswerPageSchema>;
