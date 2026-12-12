import { describe, expect, it } from 'vitest';
import { moveProvider, sameOrder } from './provider-order';

describe('moveProvider', () => {
  it('2순위를 위로 올리면 순서가 바뀐다', () => {
    expect(moveProvider(['claude', 'openai'], 1, -1)).toEqual(['openai', 'claude']);
  });

  it('범위를 벗어나면 그대로', () => {
    const order = ['claude', 'openai'] as const;
    expect(moveProvider([...order], 0, -1)).toEqual([...order]);
    expect(moveProvider([...order], 1, 1)).toEqual([...order]);
  });

  it('sameOrder', () => {
    expect(sameOrder(['claude', 'openai'], ['claude', 'openai'])).toBe(true);
    expect(sameOrder(['claude', 'openai'], ['openai', 'claude'])).toBe(false);
  });
});
