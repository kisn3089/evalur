import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_EFFORT, LLM_MAX_RETRIES, LLM_TIMEOUT_MS } from '../../config/constants.js';
import type { LlmProvider, LlmRequest } from './llm-provider.js';

/** Claude — Anthropic Messages API */
export class ClaudeProvider implements LlmProvider {
  readonly id = 'claude' as const;
  private client: Anthropic | null = null;

  constructor(
    private readonly apiKey: string | undefined,
    readonly model: string,
  ) {}

  get isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  private getClient(): Anthropic {
    if (!this.apiKey) throw new Error('ANTHROPIC_API_KEY 가 없습니다');
    this.client ??= new Anthropic({ apiKey: this.apiKey, timeout: LLM_TIMEOUT_MS, maxRetries: LLM_MAX_RETRIES });
    return this.client;
  }

  private params(request: LlmRequest): Anthropic.MessageCreateParamsNonStreaming {
    return {
      model: this.model,
      max_tokens: request.maxOutputTokens,
      // 시스템 프롬프트는 요청마다 같다 — 캐시하면 입력 단가 0.1배, 첫 토큰도 빨라진다(최소 512토큰 이상일 때만 캐시됨)
      system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: request.user }],
      thinking: { type: 'disabled' },
      output_config: { effort: CLAUDE_EFFORT },
    };
  }

  async complete(request: LlmRequest): Promise<string> {
    const message = await this.getClient().messages.create(this.params(request));
    const text = message.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('')
      .trim();
    if (!text) throw new Error(`빈 응답 (stop_reason=${message.stop_reason ?? 'unknown'})`);
    return text;
  }

  async *stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<string> {
    const events = await this.getClient().messages.create(
      { ...this.params(request), stream: true },
      { signal },
    );
    for await (const event of events) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
        yield event.delta.text;
      }
    }
  }
}
