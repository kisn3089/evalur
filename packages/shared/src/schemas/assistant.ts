import { z } from 'zod';
import {
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_MAX_OPERATIONS,
  ASSISTANT_MESSAGE_MAX,
  OPTION_LABEL_MAX,
  OPTIONS_MAX,
  QUESTION_TITLE_MAX,
  SURVEY_DESCRIPTION_MAX,
  SURVEY_TITLE_MAX,
} from '../constants.js';
import { llmProviderSchema, questionTypeSchema, surveyStatusSchema } from '../enums.js';
import { errorCodeSchema } from '../errors.js';
import { isoDateTimeSchema } from './common.js';

/*
 * 설문 편집 어시스턴트 (docs/ASSISTANT_DESIGN.md 3장, 5장).
 * 편집 계획은 LLM 출력이라 사람이 입력하는 폼보다 메시지가 덜 중요하다 — 실패하면 재시도 프롬프트에 issue 경로와 함께 들어간다.
 */

/* ───────────────────────── 편집 계획 ───────────────────────── */

/** 스냅샷 기준 번호(1부터). DB id 가 아니다 — 구조를 저장할 때마다 id 가 바뀌기 때문. */
const positionSchema = z.number().int().positive();

const textSchema = (max: number) => z.string().trim().min(1).max(max);

export const editOperationSchema = z.discriminatedUnion('op', [
  z
    .object({
      op: z.literal('meta.update'),
      title: textSchema(SURVEY_TITLE_MAX).optional(),
      description: z.string().trim().max(SURVEY_DESCRIPTION_MAX).optional(),
    })
    .refine((v) => v.title !== undefined || v.description !== undefined, { message: 'title 이나 description 이 필요합니다.' }),
  z
    .object({
      op: z.literal('question.update'),
      question: positionSchema,
      title: textSchema(QUESTION_TITLE_MAX).optional(),
      required: z.boolean().optional(),
    })
    .refine((v) => v.title !== undefined || v.required !== undefined, { message: 'title 이나 required 가 필요합니다.' }),
  z.object({ op: z.literal('question.delete'), question: positionSchema }),
  z.object({ op: z.literal('question.move'), question: positionSchema, to: positionSchema }),
  z.object({
    op: z.literal('question.changeType'),
    question: positionSchema,
    to: questionTypeSchema,
    options: z.array(textSchema(OPTION_LABEL_MAX)).max(OPTIONS_MAX).optional(),
  }),
  z.object({
    op: z.literal('question.add'),
    type: questionTypeSchema,
    title: textSchema(QUESTION_TITLE_MAX),
    /** 생략하면 편집 화면의 새 문항과 같이 필수 */
    required: z.boolean().optional(),
    /** 선택형일 때만. 개수(2개 이상)는 참조 검사(L3)가 본다 — 모자라면 모델이 clarify 하도록 오류 문장을 돌려주기 위해서다 */
    options: z.array(textSchema(OPTION_LABEL_MAX)).max(OPTIONS_MAX).optional(),
    /** 결과 목록에서의 최종 위치. 생략하면 맨 뒤 */
    to: positionSchema.optional(),
  }),
  z.object({ op: z.literal('option.add'), question: positionSchema, label: textSchema(OPTION_LABEL_MAX) }),
  z.object({
    op: z.literal('option.update'),
    question: positionSchema,
    option: positionSchema,
    label: textSchema(OPTION_LABEL_MAX),
  }),
  z.object({ op: z.literal('option.delete'), question: positionSchema, option: positionSchema }),
]);
export type EditOperation = z.infer<typeof editOperationSchema>;
export type EditOperationType = EditOperation['op'];

const operationsSchema = z.array(editOperationSchema).min(1).max(ASSISTANT_MAX_OPERATIONS);

export const UNSUPPORTED_REASONS = [
  'locked',
  'create_survey',
  'status_change',
  'delete_survey',
  'multiple_surveys',
  'generate_text',
  'other',
] as const;
export const unsupportedReasonSchema = z.enum(UNSUPPORTED_REASONS);
export type UnsupportedReason = z.infer<typeof unsupportedReasonSchema>;

export const ASSISTANT_INTENTS = ['edit', 'clarify', 'info', 'unsupported'] as const;
export const assistantIntentSchema = z.enum(ASSISTANT_INTENTS);
export type AssistantIntent = z.infer<typeof assistantIntentSchema>;

/** 모델이 `<plan>` 안에 내는 JSON. 서버는 intent·op 갈래로만 분기한다(ASSISTANT_DESIGN 3.2). */
export const editPlanSchema = z.discriminatedUnion('intent', [
  z.object({
    intent: z.literal('edit'),
    operations: operationsSchema,
  }),
  z.object({ intent: z.literal('clarify') }),
  z.object({ intent: z.literal('info') }),
  z.object({ intent: z.literal('unsupported'), reason: unsupportedReasonSchema }),
]);
export type EditPlan = z.infer<typeof editPlanSchema>;

/* ───────────────────────── 변경 내용 (diff) ───────────────────────── */

/**
 * 서버가 계산한 변경 내용 (ASSISTANT_DESIGN 3.3 5단계). 화면의 변경안 카드는 이것만 보고 그린다.
 * question·option 은 스냅샷(변경 전) 번호다. 표시 문구는 web 이 정하도록 값은 enum·boolean 그대로 둔다.
 */
export const editChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('meta.title'), before: z.string(), after: z.string() }),
  z.object({ kind: z.literal('meta.description'), before: z.string(), after: z.string() }),
  z.object({ kind: z.literal('question.title'), question: positionSchema, before: z.string(), after: z.string() }),
  z.object({ kind: z.literal('question.required'), question: positionSchema, title: z.string(), before: z.boolean(), after: z.boolean() }),
  z.object({
    kind: z.literal('question.type'),
    question: positionSchema,
    title: z.string(),
    before: questionTypeSchema,
    after: questionTypeSchema,
    /** 선택형 → 척도·주관식이면 사라지는 보기 문구 */
    removedOptions: z.array(z.string()),
    /** 척도·주관식 → 선택형이면 새 보기 문구 */
    addedOptions: z.array(z.string()),
  }),
  z.object({ kind: z.literal('question.delete'), question: positionSchema, title: z.string() }),
  z.object({ kind: z.literal('question.move'), question: positionSchema, title: z.string(), to: positionSchema }),
  /** 새 문항은 스냅샷 번호가 없으므로 결과 목록에서의 최종 위치(to)로 가리킨다 */
  z.object({
    kind: z.literal('question.add'),
    to: positionSchema,
    type: questionTypeSchema,
    title: z.string(),
    required: z.boolean(),
    options: z.array(z.string()),
  }),
  z.object({ kind: z.literal('option.add'), question: positionSchema, label: z.string() }),
  z.object({ kind: z.literal('option.update'), question: positionSchema, option: positionSchema, before: z.string(), after: z.string() }),
  z.object({ kind: z.literal('option.delete'), question: positionSchema, option: positionSchema, label: z.string() }),
]);
export type EditChange = z.infer<typeof editChangeSchema>;

/** result 이벤트에 실리는 변경안. apply 는 surveyId·baseUpdatedAt·operations 를 그대로 돌려보낸다. */
export const assistantPlanViewSchema = z.object({
  surveyId: z.number().int().positive(),
  baseUpdatedAt: isoDateTimeSchema,
  operations: operationsSchema,
  changes: z.array(editChangeSchema).min(1),
  warnings: z.array(z.string()),
});
export type AssistantPlanView = z.infer<typeof assistantPlanViewSchema>;

/** POST /admin/assistant/apply — 서버는 operations 를 믿지 않고 현재 구조에 다시 검증한다 */
export const assistantApplyRequestSchema = z.object({
  surveyId: z.number().int().positive(),
  baseUpdatedAt: isoDateTimeSchema,
  operations: operationsSchema,
});
export type AssistantApplyRequest = z.infer<typeof assistantApplyRequestSchema>;

/* ───────────────────────── 요청 ───────────────────────── */

const messageTextSchema = z
  .string()
  .trim()
  .min(1, '메시지를 입력해 주세요.')
  .max(ASSISTANT_MESSAGE_MAX, `메시지는 ${ASSISTANT_MESSAGE_MAX}자 이하로 입력해 주세요.`);

export const ASSISTANT_TURN_ROLES = ['user', 'assistant'] as const;

/** 앞선 대화 한 턴. 텍스트만 보낸다 — 구조 정보는 서버가 매 턴 새로 조회한다. */
export const assistantTurnSchema = z.object({
  role: z.enum(ASSISTANT_TURN_ROLES),
  content: messageTextSchema,
});
export type AssistantTurn = z.infer<typeof assistantTurnSchema>;

/** POST /admin/assistant/messages */
export const assistantMessageRequestSchema = z.object({
  message: messageTextSchema,
  /** 대화의 현재 대상 설문. 메시지에 설문 id 가 있으면 그쪽이 우선한다. */
  surveyId: z.number().int().positive().nullable().default(null),
  history: z
    .array(assistantTurnSchema)
    .max(ASSISTANT_HISTORY_MAX, `대화 기록은 최근 ${ASSISTANT_HISTORY_MAX}개까지만 보낼 수 있습니다.`)
    .default([]),
});
export type AssistantMessageRequest = z.infer<typeof assistantMessageRequestSchema>;
export type AssistantMessageRequestInput = z.input<typeof assistantMessageRequestSchema>;

/* ───────────────────────── 스트림 이벤트 (SSE) ───────────────────────── */

export const assistantSurveyContextSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  status: surveyStatusSchema,
  isLocked: z.boolean(),
  responseCount: z.number().int(),
  updatedAt: isoDateTimeSchema,
});
export type AssistantSurveyContext = z.infer<typeof assistantSurveyContextSchema>;

export const ASSISTANT_STATUS_STEPS = ['planning', 'validating', 'retrying'] as const;

/**
 * SSE `data:` 한 줄마다 JSON 하나. 이벤트 종류는 SSE 의 event 필드가 아니라 type 으로 구분한다.
 * 순서: context → status* → text-delta* → result → done. 스트림을 연 뒤의 오류는 error.
 */
export const assistantStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('context'), survey: assistantSurveyContextSchema }),
  z.object({
    type: z.literal('status'),
    step: z.enum(ASSISTANT_STATUS_STEPS),
    attempt: z.number().int().positive(),
  }),
  z.object({ type: z.literal('text-delta'), delta: z.string().min(1) }),
  z.object({
    type: z.literal('result'),
    intent: assistantIntentSchema,
    reason: unsupportedReasonSchema.optional(),
    /** intent 가 edit 일 때만 */
    plan: assistantPlanViewSchema.optional(),
  }),
  z.object({ type: z.literal('error'), code: errorCodeSchema, message: z.string() }),
  z.object({
    type: z.literal('done'),
    /** LLM 을 부르지 않고 서버가 답한 턴(대상 없음 등)은 null */
    provider: llmProviderSchema.nullable(),
    model: z.string().nullable(),
  }),
]);
export type AssistantStreamEvent = z.infer<typeof assistantStreamEventSchema>;
