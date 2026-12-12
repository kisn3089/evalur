import type { LlmProvider as LlmProviderId } from '@survey/shared';

/** Provider 에 넘기는 요청. 두 Provider 가 같은 프롬프트를 쓴다. */
export type LlmRequest = { system: string; user: string; maxOutputTokens: number };

/**
 * LLM Provider 포트. 구현체는 Claude(Anthropic), ChatGPT(OpenAI) 두 가지이고 테스트는 가짜 구현을 쓴다.
 * isConfigured 가 false 면 LlmService 가 후보에서 빼므로 complete() 가 호출되지 않는다.
 */
export interface LlmProvider {
  readonly id: LlmProviderId;
  readonly model: string;
  readonly isConfigured: boolean;
  /** 생성된 텍스트. 실패하면 예외를 던진다(LlmService 가 다음 후보로 넘어감). */
  complete(request: LlmRequest): Promise<string>;
  /**
   * 텍스트 delta 를 순서대로 내보낸다. signal 이 abort 되면 SDK 요청을 끊고 예외로 끝난다.
   * 첫 delta 전에 실패하면 LlmService 가 다음 후보로 넘어간다.
   */
  stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<string>;
}

/** 등록된 Provider 목록 DI 토큰 (테스트에서 overrideProvider 로 교체) */
export const LLM_PROVIDER_LIST = Symbol('LLM_PROVIDER_LIST');
