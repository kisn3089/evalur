import { z } from 'zod';
import { OPTIONS_MAX, QUESTIONS_MAX, SCALE_MAX, SCALE_MIN, TEXT_ANSWER_MAX_LENGTH } from '../constants.js';
import { surveyStatusSchema } from '../enums.js';
import { idSchema, isoDateTimeSchema, pageOf } from './common.js';
import { questionSchema } from './survey.js';

/* ───────────────────────── 요청: 응답 제출 ───────────────────────── */

const questionId = z.number().int().positive();
const optionId = z.number().int().positive();

/**
 * 문항 하나의 응답. type 은 문항 유형과 같아야 한다(서버가 설문 구조와 대조).
 * 선택 문항에 답하지 않으면 항목 자체를 빼고 보낸다 — 빈 문자열·빈 배열은 형식 오류.
 */
export const answerInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('single_choice'), questionId, optionId }),
  z.object({
    type: z.literal('multiple_choice'),
    questionId,
    optionIds: z.array(optionId).min(1, '보기를 1개 이상 골라 주세요.').max(OPTIONS_MAX),
  }),
  z.object({
    type: z.literal('text'),
    questionId,
    text: z
      .string()
      .trim()
      .min(1, '내용을 입력해 주세요.')
      .max(TEXT_ANSWER_MAX_LENGTH, `${TEXT_ANSWER_MAX_LENGTH}자 이하로 입력해 주세요.`),
  }),
  z.object({
    type: z.literal('scale'),
    questionId,
    value: z.number().int().min(SCALE_MIN).max(SCALE_MAX),
  }),
]);
export type AnswerInput = z.infer<typeof answerInputSchema>;

/** POST /surveys/:id/responses. user_id 는 받지 않는다(세션에서만). */
export const responseSubmitSchema = z.object({
  answers: z.array(answerInputSchema).max(QUESTIONS_MAX),
});
export type ResponseSubmitInput = z.input<typeof responseSubmitSchema>;

export const responseSubmitResultSchema = z.object({
  responseId: z.number().int(),
  submittedAt: isoDateTimeSchema,
});
export type ResponseSubmitResult = z.infer<typeof responseSubmitResultSchema>;

/* ───────────────────────── 응답: 응답자용 설문 ───────────────────────── */

/** GET /surveys?page&pageSize — 진행 중(published) 설문만 */
export const respondentSurveyListItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  description: z.string(),
  questionCount: z.number().int(),
  /** 로그인 사용자가 이미 응답했는지 */
  hasResponded: z.boolean(),
});
export const respondentSurveyPageSchema = pageOf(respondentSurveyListItemSchema);
export type RespondentSurveyListItem = z.infer<typeof respondentSurveyListItemSchema>;
export type RespondentSurveyPage = z.infer<typeof respondentSurveyPageSchema>;

/** GET /surveys/:id — 응답자는 published 만, 관리자는 모든 상태(미리보기) */
export const respondentSurveyDetailSchema = z.object({
  id: idSchema,
  title: z.string(),
  description: z.string(),
  status: surveyStatusSchema,
  hasResponded: z.boolean(),
  questions: z.array(questionSchema),
});
export type RespondentSurveyDetail = z.infer<typeof respondentSurveyDetailSchema>;
