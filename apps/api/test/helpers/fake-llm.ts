import type { LlmProvider as LlmProviderId } from '@survey/shared';
import type { LlmProvider, LlmRequest } from '../../src/modules/llm/llm-provider.js';

/**
 * - text: complete() 는 전체를, stream() 은 chunks(없으면 text 한 덩어리)를 돌려준다
 * - error: 호출 즉시 실패 (스트림이면 첫 delta 전에 실패)
 * - errorAfterChunks: 스트림에서 chunks 를 보낸 뒤 실패
 */
export type FakeBehavior =
  | { text: string; chunks?: readonly string[]; delayMs?: number; errorAfterChunks?: string }
  | { error: string };

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    });
  });

/**
 * 테스트용 Provider. 호출 기록을 남기고, 정해 둔 결과를 돌려주거나 실패한다.
 * isConfigured·behavior 는 테스트 중에 바꿀 수 있다(같은 앱에서 여러 상황 재현).
 * enqueue 한 동작이 있으면 호출마다 하나씩 꺼내 쓰고, 다 쓰면 behavior 로 돌아간다(재시도 시나리오).
 */
export class FakeLlmProvider implements LlmProvider {
  calls: LlmRequest[] = [];
  private queue: FakeBehavior[] = [];

  constructor(
    readonly id: LlmProviderId,
    public isConfigured: boolean,
    public behavior: FakeBehavior = { text: `${id} 요약` },
    readonly model = `${id}-test-model`,
  ) {}

  reset(isConfigured: boolean, behavior: FakeBehavior = { text: `${this.id} 요약` }) {
    this.isConfigured = isConfigured;
    this.behavior = behavior;
    this.calls = [];
    this.queue = [];
  }

  enqueue(...behaviors: FakeBehavior[]) {
    this.queue.push(...behaviors);
  }

  private next(request: LlmRequest): FakeBehavior {
    this.calls.push(request);
    return this.queue.shift() ?? this.behavior;
  }

  async complete(request: LlmRequest): Promise<string> {
    const behavior = this.next(request);
    if ('error' in behavior) throw new Error(behavior.error);
    return behavior.text;
  }

  async *stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<string> {
    const behavior = this.next(request);
    if ('error' in behavior) throw new Error(behavior.error);
    for (const chunk of behavior.chunks ?? [behavior.text]) {
      if (behavior.delayMs) await sleep(behavior.delayMs, signal);
      if (signal.aborted) throw new Error('aborted');
      yield chunk;
    }
    if (behavior.errorAfterChunks) throw new Error(behavior.errorAfterChunks);
  }
}
