import { z } from 'zod';
import {
  OPTION_LABEL_MAX,
  OPTIONS_MAX,
  OPTIONS_MIN,
  QUESTION_TITLE_MAX,
  QUESTIONS_MAX,
  SURVEY_DESCRIPTION_MAX,
  SURVEY_TITLE_MAX,
} from '../constants.js';
import { questionTypeSchema, surveyStatusSchema } from '../enums.js';
import { isoDateTimeSchema, pageOf } from './common.js';

/* ───────────────────────── 요청: 메타 ───────────────────────── */

const titleSchema = z
  .string()
  .trim()
  .min(1, '설문 제목을 입력해 주세요.')
  .max(SURVEY_TITLE_MAX, `설문 제목은 ${SURVEY_TITLE_MAX}자 이하로 입력해 주세요.`);

const descriptionSchema = z
  .string()
  .trim()
  .max(SURVEY_DESCRIPTION_MAX, `설명은 ${SURVEY_DESCRIPTION_MAX}자 이하로 입력해 주세요.`);

export const surveyMetaSchema = z.object({
  title: titleSchema,
  description: descriptionSchema.default(''),
});
export type SurveyMetaInput = z.input<typeof surveyMetaSchema>;

/* ───────────────────────── 요청: 구조 ───────────────────────── */

export const optionInputSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, '보기 내용을 입력해 주세요.')
    .max(OPTION_LABEL_MAX, `보기는 ${OPTION_LABEL_MAX}자 이하로 입력해 주세요.`),
});

const questionBase = {
  title: z
    .string()
    .trim()
    .min(1, '문항 제목을 입력해 주세요.')
    .max(QUESTION_TITLE_MAX, `문항 제목은 ${QUESTION_TITLE_MAX}자 이하로 입력해 주세요.`),
  required: z.boolean(),
};

const optionsSchema = z
  .array(optionInputSchema)
  .min(OPTIONS_MIN, `선택형 문항은 보기를 ${OPTIONS_MIN}개 이상 입력해 주세요.`)
  .max(OPTIONS_MAX, `보기는 ${OPTIONS_MAX}개까지 추가할 수 있습니다.`)
  .superRefine((options, ctx) => {
    // 같은 문항 안에서 보기 이름 중복 금지 (집계 결과에서 구분할 수 없음)
    const seen = new Map<string, number>();
    options.forEach((option, index) => {
      const first = seen.get(option.label);
      if (first !== undefined) {
        ctx.addIssue({ code: 'custom', path: [index, 'label'], message: '같은 보기가 이미 있습니다.' });
      } else {
        seen.set(option.label, index);
      }
    });
  });

/**
 * 문항 입력. type 에 따라 필드가 다르다(선택형만 options).
 * position 은 받지 않는다 — 배열 순서가 곧 순서(1부터)라 순번 중복·누락이 생길 수 없다.
 */
export const questionInputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('single_choice'), ...questionBase, options: optionsSchema }),
  z.object({ type: z.literal('multiple_choice'), ...questionBase, options: optionsSchema }),
  z.object({ type: z.literal('text'), ...questionBase }),
  z.object({ type: z.literal('scale'), ...questionBase }),
]);
export type QuestionInput = z.infer<typeof questionInputSchema>;

export const surveyStructureSchema = z.object({
  questions: z
    .array(questionInputSchema)
    .min(1, '문항을 1개 이상 추가해 주세요.')
    .max(QUESTIONS_MAX, `문항은 ${QUESTIONS_MAX}개까지 추가할 수 있습니다.`),
});
export type SurveyStructureInput = z.input<typeof surveyStructureSchema>;

/** POST /admin/surveys — 생성 시 상태는 항상 draft */
export const surveyCreateSchema = surveyMetaSchema.extend(surveyStructureSchema.shape);
export type SurveyCreateInput = z.input<typeof surveyCreateSchema>;

/** PATCH /admin/surveys/:id — 메타·상태만. 응답이 있어도 허용된다. */
export const surveyMetaUpdateSchema = z
  .object({
    title: titleSchema.optional(),
    description: descriptionSchema.optional(),
    status: surveyStatusSchema.optional(),
  })
  .refine((v) => v.title !== undefined || v.description !== undefined || v.status !== undefined, {
    message: '변경할 항목이 없습니다.',
  });
export type SurveyMetaUpdateInput = z.input<typeof surveyMetaUpdateSchema>;

/* ───────────────────────── 응답 ───────────────────────── */

/** 관리자 설문 목록 항목 (GET /admin/surveys?page&pageSize) */
export const adminSurveyListItemSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  status: surveyStatusSchema,
  questionCount: z.number().int(),
  responseCount: z.number().int(),
  updatedAt: isoDateTimeSchema,
});
export const adminSurveyPageSchema = pageOf(adminSurveyListItemSchema);
export type AdminSurveyListItem = z.infer<typeof adminSurveyListItemSchema>;
export type AdminSurveyPage = z.infer<typeof adminSurveyPageSchema>;

export const questionOptionSchema = z.object({
  id: z.number().int(),
  label: z.string(),
  position: z.number().int(),
});

export const questionSchema = z.object({
  id: z.number().int(),
  type: questionTypeSchema,
  title: z.string(),
  required: z.boolean(),
  position: z.number().int(),
  /** 선택형이 아니면 빈 배열 */
  options: z.array(questionOptionSchema),
});
export type Question = z.infer<typeof questionSchema>;

/** GET/POST/PATCH/PUT /admin/surveys[/:id][/questions] 응답 */
export const adminSurveyDetailSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  description: z.string(),
  status: surveyStatusSchema,
  /** 응답이 1건 이상이면 문항 구조를 바꿀 수 없다 (PUT questions → 409 SURVEY_LOCKED) */
  isLocked: z.boolean(),
  responseCount: z.number().int(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  questions: z.array(questionSchema),
});
export type AdminSurveyDetail = z.infer<typeof adminSurveyDetailSchema>;
