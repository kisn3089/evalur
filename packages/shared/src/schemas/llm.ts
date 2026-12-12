import { z } from 'zod';
import { LLM_PROVIDERS, type LlmProvider, llmProviderSchema } from '../enums.js';
import { idSchema, isoDateTimeSchema } from './common.js';

export const LLM_PROVIDER_LABELS: Record<LlmProvider, string> = {
  claude: 'Claude (Anthropic)',
  openai: 'ChatGPT (OpenAI)',
};

/** 우선순위: 지원 Provider 전체의 순열이어야 한다(중복·누락 불가). 앞일수록 먼저 호출. */
export const llmProviderOrderSchema = z
  .array(llmProviderSchema)
  .length(LLM_PROVIDERS.length, `Provider ${LLM_PROVIDERS.length}개의 순서를 모두 지정해 주세요.`)
  .refine((order) => new Set(order).size === order.length, { message: '같은 Provider를 두 번 지정할 수 없습니다.' });
export type LlmProviderOrder = z.infer<typeof llmProviderOrderSchema>;

/** PUT /admin/settings/llm */
export const llmSettingsUpdateSchema = z.object({ providerOrder: llmProviderOrderSchema });
export type LlmSettingsUpdateInput = z.input<typeof llmSettingsUpdateSchema>;

/** Provider 상태. 키 값은 절대 내보내지 않고 등록 여부만 알린다. */
export const llmProviderStatusSchema = z.object({
  provider: llmProviderSchema,
  label: z.string(),
  model: z.string(),
  isConfigured: z.boolean(),
});
export type LlmProviderStatus = z.infer<typeof llmProviderStatusSchema>;

/** GET·PUT /admin/settings/llm 응답 */
export const llmSettingsViewSchema = z.object({
  providerOrder: llmProviderOrderSchema,
  /** providerOrder 순서대로 */
  providers: z.array(llmProviderStatusSchema),
  /** 실제 호출 후보 = providerOrder 중 키가 등록된 것만 */
  activeOrder: z.array(llmProviderSchema),
  /** 관리자가 한 번도 저장하지 않았으면 null (기본 순서 사용 중) */
  updatedAt: isoDateTimeSchema.nullable(),
});
export type LlmSettingsView = z.infer<typeof llmSettingsViewSchema>;

/* ───────────────────────── 주관식 요약 ───────────────────────── */

export const questionSummarySchema = z.object({
  questionId: idSchema,
  summary: z.string(),
  /** 실제로 응답한 Provider·모델 (fallback 이 일어났다면 2순위) */
  provider: llmProviderSchema,
  model: z.string(),
  /** 요약을 만들 때의 주관식 응답 수 */
  answerCount: z.number().int(),
  /** 지금의 주관식 응답 수 */
  currentAnswerCount: z.number().int(),
  isStale: z.boolean(),
  createdAt: isoDateTimeSchema,
});
export type QuestionSummary = z.infer<typeof questionSummarySchema>;

/** GET /admin/surveys/:id/summaries */
export const summaryListSchema = z.object({
  llmEnabled: z.boolean(),
  activeOrder: z.array(llmProviderSchema),
  items: z.array(questionSummarySchema),
});
export type SummaryList = z.infer<typeof summaryListSchema>;
