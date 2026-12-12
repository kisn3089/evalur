import OpenAI from 'openai';
import { LLM_MAX_RETRIES, LLM_TIMEOUT_MS, OPENAI_REASONING_EFFORT } from '../../config/constants.js';
import type { LlmProvider, LlmRequest } from './llm-provider.js';

/** ChatGPT — OpenAI Responses API */
export class OpenAiProvider implements LlmProvider {
  readonly id = 'openai' as const;
  private client: OpenAI | null = null;

  constructor(
    private readonly apiKey: string | undefined,
    readonly model: string,
  ) {}

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  private getClient(): OpenAI {
    if (!this.apiKey) throw new Error('OPENAI_API_KEY 가 없습니다');
    this.client ??= new OpenAI({ apiKey: this.apiKey, timeout: LLM_TIMEOUT_MS, maxRetries: LLM_MAX_RETRIES });
    return this.client;
  }

  // 1024토큰 이상의 같은 접두부는 OpenAI 가 자동으로 캐시한다 — 별도 설정이 필요 없다
  private params(request: LlmRequest): OpenAI.Responses.ResponseCreateParamsNonStreaming {
    return {
      model: this.model,
      instructions: request.system,
      input: request.user,
      max_output_tokens: request.maxOutputTokens,
      reasoning: { effort: OPENAI_REASONING_EFFORT },
    };
  }

  async complete(request: LlmRequest): Promise<string> {
    const response = await this.getClient().responses.create(this.params(request));
    const text = response.output_text.trim();
    if (!text) throw new Error(`빈 응답 (status=${response.status ?? 'unknown'})`);
    return text;
  }

  async *stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<string> {
    const events = await this.getClient().responses.create(
      { ...this.params(request), stream: true },
      { signal },
    );
    for await (const event of events) {
      if (event.type === 'response.output_text.delta' && event.delta) yield event.delta;
      // 스트림 안에서 보고되는 실패는 예외로 바꿔야 LlmService 가 실패로 처리한다
      if (event.type === 'response.failed') throw new Error(`응답 실패 (${event.response.error?.code ?? 'unknown'})`);
      if (event.type === 'error') throw new Error(`스트림 오류 (${event.code ?? 'unknown'})`);
    }
  }
}
