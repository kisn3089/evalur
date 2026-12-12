import type { LlmProviderOrder } from '@survey/shared';

/** index 의 Provider 를 한 칸 위(-1)·아래(+1)로 옮긴다. 범위를 벗어나면 그대로 돌려준다. */
export function moveProvider(order: LlmProviderOrder, index: number, direction: -1 | 1): LlmProviderOrder {
  const to = index + direction;
  if (index < 0 || index >= order.length || to < 0 || to >= order.length) return order;
  const next = [...order];
  const [moved] = next.splice(index, 1);
  if (moved === undefined) return order;
  next.splice(to, 0, moved);
  return next;
}

export const sameOrder = (a: LlmProviderOrder, b: LlmProviderOrder) =>
  a.length === b.length && a.every((v, i) => v === b[i]);
