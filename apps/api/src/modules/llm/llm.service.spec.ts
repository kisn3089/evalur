import type { LlmProviderOrder } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { FakeLlmProvider } from '../../../test/helpers/fake-llm.js';
import { AppException } from '../../common/errors/app.exception.js';
import { LlmService } from './llm.service.js';

const request = { system: 's', user: 'u', maxOutputTokens: 10 };
const orderSource = (order: LlmProviderOrder) => ({
  getLlmProviderOrder: async () => ({ order, updatedAt: null }),
});

async function catchApp(promise: Promise<unknown>): Promise<AppException> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppException) return error;
    throw error;
  }
  throw new Error('AppException 이 발생해야 합니다');
}

describe('LlmService 우선순위·fallback (SPEC 3.7)', () => {
  it('기본 순서(Claude 우선)에서 둘 다 키가 있으면 Claude 만 호출한다', async () => {
    const claude = new FakeLlmProvider('claude', true);
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    expect(await llm.generate(request)).toEqual({ text: 'claude 요약', provider: 'claude', model: 'claude-test-model' });
    expect(openai.calls).toHaveLength(0);
  });

  it('관리자가 순서를 바꾸면 ChatGPT 를 먼저 호출한다', async () => {
    const claude = new FakeLlmProvider('claude', true);
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['openai', 'claude']));

    expect((await llm.generate(request)).provider).toBe('openai');
    expect(claude.calls).toHaveLength(0);
  });

  it('ChatGPT 키만 있으면 Claude 는 호출하지 않고 오류 없이 ChatGPT 만 쓴다', async () => {
    const claude = new FakeLlmProvider('claude', false, { error: '호출되면 안 됨' });
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    expect((await llm.generate(request)).provider).toBe('openai');
    expect(claude.calls).toHaveLength(0);
    expect(await llm.isEnabled()).toBe(true);
    expect((await llm.view()).activeOrder).toEqual(['openai']);
  });

  it('1순위가 실패하면 2순위로 넘어간다', async () => {
    const claude = new FakeLlmProvider('claude', true, { error: '529 overloaded' });
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    expect((await llm.generate(request)).provider).toBe('openai');
    expect(claude.calls).toHaveLength(1);
    expect(openai.calls).toHaveLength(1);
  });

  it('후보가 모두 실패하면 502 LLM_FAILED, 메시지에 시도 순서', async () => {
    const llm = new LlmService(
      [new FakeLlmProvider('claude', true, { error: 'x' }), new FakeLlmProvider('openai', true, { error: 'y' })],
      orderSource(['claude', 'openai']),
    );
    const error = await catchApp(llm.generate(request));
    expect(error.code).toBe('LLM_FAILED');
    expect(error.getStatus()).toBe(502);
    expect(error.message).toContain('Claude (Anthropic) → ChatGPT (OpenAI)');
  });

  it('키가 하나도 없으면 503 LLM_DISABLED, 아무것도 호출하지 않는다', async () => {
    const claude = new FakeLlmProvider('claude', false);
    const openai = new FakeLlmProvider('openai', false);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    const error = await catchApp(llm.generate(request));
    expect(error.code).toBe('LLM_DISABLED');
    expect(error.getStatus()).toBe(503);
    expect(claude.calls.length + openai.calls.length).toBe(0);
    expect(await llm.isEnabled()).toBe(false);
  });

  it('view 는 순서대로 Provider 상태를 주고 키 값은 담지 않는다', async () => {
    const llm = new LlmService(
      [new FakeLlmProvider('claude', true), new FakeLlmProvider('openai', false)],
      orderSource(['openai', 'claude']),
    );
    const view = await llm.view();
    expect(view.providers.map((p) => [p.provider, p.isConfigured])).toEqual([
      ['openai', false],
      ['claude', true],
    ]);
    expect(view.activeOrder).toEqual(['claude']);
    expect(JSON.stringify(view)).not.toMatch(/key/i);
  });
});

describe('LlmService.openStream (ASSISTANT_DESIGN 6.1)', () => {
  const collect = async (chunks: AsyncIterable<string>) => {
    const out: string[] = [];
    for await (const chunk of chunks) out.push(chunk);
    return out;
  };

  it('첫 delta 부터 모든 delta 를 순서대로 내보내고 응답한 Provider 를 알린다', async () => {
    const claude = new FakeLlmProvider('claude', true, { text: '', chunks: ['가', '나', '다'] });
    const llm = new LlmService([claude, new FakeLlmProvider('openai', true)], orderSource(['claude', 'openai']));

    const stream = await llm.openStream(request, new AbortController().signal);
    expect(stream.provider).toBe('claude');
    expect(await collect(stream.chunks)).toEqual(['가', '나', '다']);
  });

  it('첫 delta 전에 실패하면 다음 Provider 로 넘어간다', async () => {
    const claude = new FakeLlmProvider('claude', true, { error: '529 overloaded' });
    const openai = new FakeLlmProvider('openai', true, { text: '', chunks: ['ok'] });
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    const stream = await llm.openStream(request, new AbortController().signal);
    expect(stream.provider).toBe('openai');
    expect(await collect(stream.chunks)).toEqual(['ok']);
  });

  it('첫 delta 가 제한 시간 안에 오지 않으면 다음 Provider 로 넘어간다', async () => {
    const claude = new FakeLlmProvider('claude', true, { text: '', chunks: ['늦음'], delayMs: 200 });
    const openai = new FakeLlmProvider('openai', true, { text: '', chunks: ['ok'] });
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    expect((await llm.openStream(request, new AbortController().signal, 20)).provider).toBe('openai');
  });

  it('빈 스트림은 실패로 보고 다음 Provider 로 넘어간다', async () => {
    const claude = new FakeLlmProvider('claude', true, { text: '', chunks: [] });
    const llm = new LlmService([claude, new FakeLlmProvider('openai', true)], orderSource(['claude', 'openai']));

    expect((await llm.openStream(request, new AbortController().signal)).provider).toBe('openai');
  });

  it('첫 delta 이후의 실패는 fallback 하지 않고 순회 중 예외로 올라간다', async () => {
    const claude = new FakeLlmProvider('claude', true, { text: '', chunks: ['앞부분'], errorAfterChunks: 'connection reset' });
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));

    const stream = await llm.openStream(request, new AbortController().signal);
    await expect(collect(stream.chunks)).rejects.toThrow('connection reset');
    expect(openai.calls).toHaveLength(0);
  });

  it('후보가 모두 실패하면 502 LLM_FAILED, 키가 없으면 503 LLM_DISABLED', async () => {
    const failing = new LlmService(
      [new FakeLlmProvider('claude', true, { error: 'x' }), new FakeLlmProvider('openai', true, { error: 'y' })],
      orderSource(['claude', 'openai']),
    );
    expect((await catchApp(failing.openStream(request, new AbortController().signal))).code).toBe('LLM_FAILED');

    const disabled = new LlmService(
      [new FakeLlmProvider('claude', false), new FakeLlmProvider('openai', false)],
      orderSource(['claude', 'openai']),
    );
    expect((await catchApp(disabled.openStream(request, new AbortController().signal))).code).toBe('LLM_DISABLED');
  });

  it('호출한 쪽이 이미 abort 했으면 다음 Provider 를 시도하지 않는다', async () => {
    const claude = new FakeLlmProvider('claude', true, { text: '', chunks: ['x'], delayMs: 50 });
    const openai = new FakeLlmProvider('openai', true);
    const llm = new LlmService([claude, openai], orderSource(['claude', 'openai']));
    const controller = new AbortController();

    const pending = llm.openStream(request, controller.signal);
    controller.abort();
    expect((await catchApp(pending)).code).toBe('LLM_FAILED');
    expect(openai.calls).toHaveLength(0);
  });
});
