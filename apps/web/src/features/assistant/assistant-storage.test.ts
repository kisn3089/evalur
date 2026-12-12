import type { AssistantSurveyContext } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { type AssistantAction, assistantReducer, createInitialState } from './assistant-state';
import { parseStoredChat, STORED_ENTRIES_MAX, toStoredChat } from './assistant-storage';

const SURVEY: AssistantSurveyContext = {
  id: 4,
  title: '온보딩 설문',
  status: 'published',
  isLocked: false,
  responseCount: 0,
  updatedAt: '2026-12-06T00:00:00.000Z',
};

describe('assistant-storage', () => {
  it('저장한 대화(구분선 포함)를 그대로 다시 읽는다', () => {
    const state = [
      { type: 'send', text: '안녕' },
      { type: 'stop' },
      { type: 'select-target', target: { ...SURVEY, id: 5 } },
    ] satisfies AssistantAction[];
    const stored = toStoredChat(state.reduce(assistantReducer, createInitialState(SURVEY)));
    expect(stored.entries.map((e) => e.kind)).toEqual(['user', 'assistant', 'divider', 'system']);
    expect(parseStoredChat(JSON.stringify(stored))).toEqual(stored);
  });

  it('최근 STORED_ENTRIES_MAX 개 항목만 저장한다', () => {
    let state = createInitialState(SURVEY);
    for (let i = 0; i < STORED_ENTRIES_MAX; i += 1) {
      state = assistantReducer(state, { type: 'send', text: `메시지 ${i}` });
      state = assistantReducer(state, { type: 'stop' });
    }
    const stored = toStoredChat(state);
    expect(stored.entries).toHaveLength(STORED_ENTRIES_MAX);
    expect(stored.entries.at(-1)).toEqual(state.entries.at(-1));
    expect(stored.nextId).toBe(state.nextId);
  });

  it('없거나 깨졌거나 형식이 다른 저장값은 null (빈 대화로 시작)', () => {
    expect(parseStoredChat(null)).toBeNull();
    expect(parseStoredChat('{not json')).toBeNull();
    expect(parseStoredChat(JSON.stringify({ entries: [{ kind: 'user', id: 'm1' }], nextId: 2, target: null }))).toBeNull();
    expect(parseStoredChat(JSON.stringify({ entries: [], nextId: 0, target: null }))).toBeNull();
  });
});
