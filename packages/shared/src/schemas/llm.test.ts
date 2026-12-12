import { describe, expect, it } from 'vitest';
import '../index.js';
import { DEFAULT_LLM_PROVIDER_ORDER } from '../constants.js';
import { llmProviderOrderSchema } from './llm.js';

describe('llmProviderOrderSchema', () => {
  it('기본 순서는 Claude 우선이고 스키마를 통과한다', () => {
    expect(DEFAULT_LLM_PROVIDER_ORDER[0]).toBe('claude');
    expect(llmProviderOrderSchema.parse([...DEFAULT_LLM_PROVIDER_ORDER])).toEqual(['claude', 'openai']);
  });

  it('순서를 바꾼 순열은 허용', () => {
    expect(llmProviderOrderSchema.parse(['openai', 'claude'])).toEqual(['openai', 'claude']);
  });

  it.each([[['claude', 'claude']], [['claude']], [['claude', 'openai', 'gemini']], [[]]])('%j 는 거부', (order) => {
    expect(llmProviderOrderSchema.safeParse(order).success).toBe(false);
  });
});
