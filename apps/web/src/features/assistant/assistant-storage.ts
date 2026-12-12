import { assistantIntentSchema, assistantPlanViewSchema, assistantSurveyContextSchema } from '@survey/shared';
import { z } from 'zod';
import type { AssistantState, ChatEntry } from './assistant-state';

/*
 * 편집 어시스턴트 대화를 탭의 sessionStorage 에 보관한다 (docs/ASSISTANT_DESIGN.md 7.2).
 * 서버 저장은 범위 밖(PRD OUT). 탭을 닫거나 로그아웃하면 사라진다.
 * 저장소는 브라우저 밖에서 바뀔 수 있는 입력이므로 읽을 때 반드시 parse 한다.
 */

const KEY_PREFIX = 'evalur:assistant-chat:';
/** 저장할 최근 항목 수. 턴마다 1000자 제한이라 이 정도면 sessionStorage(약 5MB)에 한참 못 미친다 */
export const STORED_ENTRIES_MAX = 200;

const stepSchema = z.object({
  key: z.string(),
  label: z.string(),
  status: z.enum(['running', 'complete', 'error']),
});

// 손으로 쓴 ChatEntry 타입과 어긋나면 이 annotation 에서 컴파일 오류가 난다
const chatEntrySchema: z.ZodType<ChatEntry> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('user'), id: z.string(), text: z.string() }),
  z.object({
    kind: z.literal('assistant'),
    id: z.string(),
    text: z.string(),
    status: z.enum(['loading', 'streaming', 'done', 'stopped', 'error']),
    steps: z.array(stepSchema),
    intent: assistantIntentSchema.nullable(),
    plan: assistantPlanViewSchema.nullable(),
    planStatus: z.enum(['pending', 'applying', 'applied', 'cancelled', 'stale', 'failed']).nullable(),
    error: z.string().nullable(),
  }),
  z.object({
    kind: z.literal('system'),
    id: z.string(),
    text: z.string(),
    link: z.object({ href: z.string(), label: z.string() }).optional(),
  }),
  z.object({ kind: z.literal('divider'), id: z.string(), reason: z.enum(['applied', 'cancelled', 'stopped']) }),
]);

const storedChatSchema = z.object({
  entries: z.array(chatEntrySchema),
  nextId: z.number().int().positive(),
  target: assistantSurveyContextSchema.nullable(),
});
export type StoredChat = z.infer<typeof storedChatSchema>;

const keyFor = (userId: number) => `${KEY_PREFIX}${userId}`;

/** 사생활 보호 모드·용량 초과 등으로 저장소를 쓸 수 없으면 null — 대화는 화면 상태로만 이어진다 */
function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function toStoredChat(state: AssistantState): StoredChat {
  return { entries: state.entries.slice(-STORED_ENTRIES_MAX), nextId: state.nextId, target: state.target };
}

/** 저장값이 없거나 형식이 맞지 않으면 null (빈 대화로 시작) */
export function parseStoredChat(raw: string | null): StoredChat | null {
  if (!raw) return null;
  try {
    const result = storedChatSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function loadChat(userId: number): StoredChat | null {
  const store = storage();
  if (!store) return null;
  try {
    return parseStoredChat(store.getItem(keyFor(userId)));
  } catch {
    return null;
  }
}

/** 빈 대화는 쓰지 않는다 — 마운트 직후(복원 전) 렌더링이 보관한 대화를 지우지 않게 */
export function saveChat(userId: number, state: AssistantState): void {
  const store = storage();
  if (!store || state.entries.length === 0) return;
  try {
    store.setItem(keyFor(userId), JSON.stringify(toStoredChat(state)));
  } catch {
    // 용량 초과 등: 저장을 건너뛰고 화면 상태는 그대로 쓴다
  }
}

/** [새 대화]: 이 사용자의 보관한 대화를 지운다 (saveChat 은 빈 대화를 쓰지 않으므로 따로 지워야 함) */
export function clearChat(userId: number): void {
  try {
    storage()?.removeItem(keyFor(userId));
  } catch {
    // 저장소 접근 실패는 무시한다
  }
}

/** 로그아웃할 때 이 탭에 보관한 모든 사용자의 대화를 지운다 */
export function clearStoredChats(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i)).filter(
      (key): key is string => key?.startsWith(KEY_PREFIX) ?? false,
    );
    for (const key of keys) store.removeItem(key);
  } catch {
    // 저장소 접근 실패는 무시한다 (남은 값도 탭을 닫으면 사라짐)
  }
}
