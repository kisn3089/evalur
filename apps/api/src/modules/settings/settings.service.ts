import { Inject, Injectable, Logger } from '@nestjs/common';
import { DEFAULT_LLM_PROVIDER_ORDER, type LlmProviderOrder, llmProviderOrderSchema } from '@survey/shared';
import { SettingsRepository } from './settings.repository.js';

export const SETTING_KEYS = { llmProviderOrder: 'llm.providerOrder' } as const;

/** app_settings 의 키별 읽기·쓰기. 값은 읽을 때마다 shared 스키마로 검증한다. */
@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(@Inject(SettingsRepository) private readonly repo: SettingsRepository) {}

  /** 저장된 값이 없거나 형식이 깨졌으면 기본 순서(Claude 우선)를 쓴다 — 설정 때문에 요약이 막히지 않게. */
  async getLlmProviderOrder(): Promise<{ order: LlmProviderOrder; updatedAt: Date | null }> {
    const row = await this.repo.get(SETTING_KEYS.llmProviderOrder);
    if (!row) return { order: [...DEFAULT_LLM_PROVIDER_ORDER], updatedAt: null };

    const parsed = llmProviderOrderSchema.safeParse(row.value);
    if (!parsed.success) {
      this.logger.warn(`${SETTING_KEYS.llmProviderOrder} 값이 올바르지 않아 기본 순서를 사용합니다`);
      return { order: [...DEFAULT_LLM_PROVIDER_ORDER], updatedAt: null };
    }
    return { order: parsed.data, updatedAt: row.updatedAt };
  }

  async setLlmProviderOrder(order: LlmProviderOrder, updatedBy: number): Promise<Date> {
    return this.repo.set(SETTING_KEYS.llmProviderOrder, order, updatedBy);
  }
}
