import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  LLM_PROVIDER_LABELS,
  type LlmProvider as LlmProviderId,
  type LlmProviderOrder,
  type LlmSettingsView,
} from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { LLM_TIMEOUT_MS } from '../../config/constants.js';
import { SettingsService } from '../settings/settings.service.js';
import { describeLlmError } from './llm-error.js';
import { LLM_PROVIDER_LIST, type LlmProvider, type LlmRequest } from './llm-provider.js';

export type LlmResult = { text: string; provider: LlmProviderId; model: string };

/** 첫 delta 를 받은 뒤의 스트림. chunks 는 첫 delta 부터 다시 내보낸다. */
export type LlmStream = { provider: LlmProviderId; model: string; chunks: AsyncIterable<string> };

/** 첫 delta 를 이미 꺼냈으므로 그것을 앞에 붙여 나머지를 이어서 내보낸다 */
async function* prepend(first: string, rest: AsyncIterator<string>): AsyncGenerator<string> {
  yield first;
  for (let next = await rest.next(); !next.done; next = await rest.next()) yield next.value;
}

/** 시간 안에 첫 delta 가 오지 않으면 attempt 를 abort 해 SDK 요청을 끊는다 */
async function firstChunk(iterator: AsyncIterator<string>, attempt: AbortController, timeoutMs: number): Promise<string> {
  const timer = setTimeout(() => attempt.abort(new Error(`첫 응답 ${timeoutMs}ms 초과`)), timeoutMs);
  try {
    const first = await iterator.next();
    if (first.done) throw new Error('빈 응답');
    return first.value;
  } finally {
    clearTimeout(timer);
  }
}

const nextHint = (index: number, total: number) => (index < total - 1 ? ', 다음 Provider 로 넘어갑니다' : ', 남은 Provider 가 없습니다');

/** 우선순위를 읽는 곳. 실제로는 SettingsService, 테스트에서는 가짜 객체 */
export type LlmOrderSource = Pick<SettingsService, 'getLlmProviderOrder'>;

/**
 * 우선순위·fallback (docs/SPEC.md 3.7).
 * 후보 = 관리자 설정 순서 중 키가 등록된 Provider. 앞에서부터 호출하고 실패하면 다음 후보로 넘어간다.
 * 키가 없는 Provider 는 호출하지도, 실패로 기록하지도 않는다 → ChatGPT 키만 있으면 ChatGPT 만 조용히 쓴다.
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly byId: Map<LlmProviderId, LlmProvider>;

  constructor(
    @Inject(LLM_PROVIDER_LIST) providers: readonly LlmProvider[],
    @Inject(SettingsService) private readonly settings: LlmOrderSource,
  ) {
    this.byId = new Map(providers.map((p) => [p.id, p]));
  }

  /** 순서대로 정렬한 후보 (키 등록된 것만) */
  activeProviders(order: LlmProviderOrder): LlmProvider[] {
    return order.flatMap((id) => {
      const provider = this.byId.get(id);
      return provider?.isConfigured ? [provider] : [];
    });
  }

  async isEnabled(): Promise<boolean> {
    const { order } = await this.settings.getLlmProviderOrder();
    return this.activeProviders(order).length > 0;
  }

  async view(): Promise<LlmSettingsView> {
    const { order, updatedAt } = await this.settings.getLlmProviderOrder();
    return {
      providerOrder: order,
      providers: order.map((id) => {
        const provider = this.byId.get(id);
        return {
          provider: id,
          label: LLM_PROVIDER_LABELS[id],
          model: provider?.model ?? '',
          isConfigured: provider?.isConfigured ?? false,
        };
      }),
      activeOrder: this.activeProviders(order).map((p) => p.id),
      updatedAt: updatedAt?.toISOString() ?? null,
    };
  }

  async generate(request: LlmRequest): Promise<LlmResult> {
    const { order } = await this.settings.getLlmProviderOrder();
    const candidates = this.activeProviders(order);
    if (candidates.length === 0) throw new AppException('LLM_DISABLED');

    for (const [index, provider] of candidates.entries()) {
      try {
        const text = await provider.complete(request);
        return { text, provider: provider.id, model: provider.model };
      } catch (error) {
        // 키·원문은 남기지 않는다. 다음 후보로 넘어간다.
        this.logger.warn(`[${provider.id}/${provider.model}] 요약 실패${nextHint(index, candidates.length)} — ${describeLlmError(error)}`);
      }
    }
    throw new AppException('LLM_FAILED', {
      message: `요약을 만들지 못했습니다. 시도한 Provider: ${candidates.map((p) => LLM_PROVIDER_LABELS[p.id]).join(' → ')}`,
    });
  }

  /**
   * 스트리밍 호출 (docs/ASSISTANT_DESIGN.md 6.1). 후보 결정은 generate() 와 같다.
   * fallback 은 **첫 delta 를 받기 전까지만** 한다. 이미 사용자에게 보낸 문장 뒤에 다른 모델의 문장이 이어 붙지 않게 하려는 것.
   * 첫 delta 이후의 실패는 chunks 순회 중 예외로 그대로 올라간다.
   */
  async openStream(request: LlmRequest, signal: AbortSignal, firstChunkTimeoutMs = LLM_TIMEOUT_MS): Promise<LlmStream> {
    const { order } = await this.settings.getLlmProviderOrder();
    const candidates = this.activeProviders(order);
    if (candidates.length === 0) throw new AppException('LLM_DISABLED');

    for (const [index, provider] of candidates.entries()) {
      if (signal.aborted) break;
      const attempt = new AbortController();
      const unlink = () => attempt.abort(signal.reason);
      signal.addEventListener('abort', unlink, { once: true });
      const iterator = provider.stream(request, attempt.signal)[Symbol.asyncIterator]();
      try {
        const first = await firstChunk(iterator, attempt, firstChunkTimeoutMs);
        return { provider: provider.id, model: provider.model, chunks: prepend(first, iterator) };
      } catch (error) {
        signal.removeEventListener('abort', unlink);
        attempt.abort();
        this.logger.warn(`[${provider.id}/${provider.model}] 스트림 시작 실패${nextHint(index, candidates.length)} — ${describeLlmError(error)}`);
      }
    }
    throw new AppException('LLM_FAILED', {
      message: `응답을 만들지 못했습니다. 시도한 Provider: ${candidates.map((p) => LLM_PROVIDER_LABELS[p.id]).join(' → ')}`,
    });
  }
}
