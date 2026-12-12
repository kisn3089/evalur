import {
  type AdminSurveyDetail,
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_MESSAGE_MAX,
  type AssistantPlanView,
  type AssistantStreamEvent,
  type AssistantSurveyContext,
} from '@survey/shared';
import { describe, expect, it } from 'vitest';
import {
  type AssistantAction,
  type AssistantState,
  assistantReducer,
  buildHistory,
  contextFromListItem,
  closedBoundary,
  createInitialState,
  isApplying,
  pendingPlanEntry,
  STREAM_CLOSED_MESSAGE,
} from './assistant-state';
import { describeChange } from './change-format';

const SURVEY: AssistantSurveyContext = {
  id: 4,
  title: '온보딩 설문',
  status: 'published',
  isLocked: false,
  responseCount: 0,
  updatedAt: '2026-12-06T00:00:00.000Z',
};

const PLAN: AssistantPlanView = {
  surveyId: 4,
  baseUpdatedAt: SURVEY.updatedAt,
  operations: [{ op: 'option.delete', question: 1, option: 3 }],
  changes: [{ kind: 'option.delete', question: 1, option: 3, label: '모름' }],
  warnings: [],
};

const run = (state: AssistantState, actions: readonly AssistantAction[]) => actions.reduce(assistantReducer, state);
const stream = (...events: AssistantStreamEvent[]): AssistantAction[] => events.map((event) => ({ type: 'stream', event }));

/** 대상이 정해진 상태에서 한 턴을 보내고 변경안까지 받은 상태 */
function withPlan(): AssistantState {
  return run(createInitialState(SURVEY), [
    { type: 'send', text: '1번 문항 3번 보기 지워줘' },
    ...stream(
      { type: 'context', survey: SURVEY },
      { type: 'status', step: 'planning', attempt: 1 },
      { type: 'status', step: 'validating', attempt: 1 },
      { type: 'text-delta', delta: '3번 보기를 ' },
      { type: 'text-delta', delta: '삭제합니다.' },
      { type: 'result', intent: 'edit', plan: PLAN },
      { type: 'done', provider: 'openai', model: 'm' },
    ),
  ]);
}

const lastAssistant = (state: AssistantState) => {
  const entry = state.entries.findLast((e) => e.kind === 'assistant');
  if (entry?.kind !== 'assistant') throw new Error('assistant 항목이 없습니다');
  return entry;
};

describe('assistantReducer: 스트림', () => {
  it('send 직후에는 로딩 중인 assistant 항목이 생긴다 (첫 text-delta 전까지 로딩 표시)', () => {
    const state = assistantReducer(createInitialState(SURVEY), { type: 'send', text: '안녕' });
    expect(state.isStreaming).toBe(true);
    expect(state.entries.map((e) => e.kind)).toEqual(['user', 'assistant']);
    expect(lastAssistant(state)).toMatchObject({ status: 'loading', text: '' });
  });

  it('status 는 단계를 쌓고 앞 단계를 완료로, text-delta 는 이어 붙이며 단계를 모두 완료로 바꾼다', () => {
    const state = withPlan();
    const entry = lastAssistant(state);
    expect(entry.text).toBe('3번 보기를 삭제합니다.');
    expect(entry.status).toBe('done');
    expect(entry.steps).toEqual([
      { key: 'planning-1', label: '변경안 만들기', status: 'complete' },
      { key: 'validating-1', label: '변경안 검증', status: 'complete' },
    ]);
    expect(entry.planStatus).toBe('pending');
    expect(state.isStreaming).toBe(false);
    expect(pendingPlanEntry(state)?.plan).toEqual(PLAN);
  });

  it('context 로 대상이 바뀌면 진행 중인 답변 앞에 시스템 메시지를 넣는다', () => {
    const other = { ...SURVEY, id: 7, title: '다른 설문' };
    const state = run(createInitialState(SURVEY), [{ type: 'send', text: 'id 7 설문' }, ...stream({ type: 'context', survey: other })]);
    expect(state.target?.id).toBe(7);
    expect(state.entries.map((e) => e.kind)).toEqual(['user', 'system', 'assistant']);
    expect(state.entries[1]).toMatchObject({ text: '대상 설문: #7 다른 설문' });
  });

  it('같은 대상의 context 는 정보만 갱신하고 시스템 메시지를 넣지 않는다', () => {
    const state = run(createInitialState(SURVEY), [
      { type: 'send', text: 'x' },
      ...stream({ type: 'context', survey: { ...SURVEY, isLocked: true } }),
    ]);
    expect(state.entries.some((e) => e.kind === 'system')).toBe(false);
    expect(state.target?.isLocked).toBe(true);
  });

  it('error 이벤트는 문구를 남기고 진행 중인 단계를 실패로 표시한다', () => {
    const state = run(createInitialState(SURVEY), [
      { type: 'send', text: 'x' },
      ...stream({ type: 'status', step: 'planning', attempt: 1 }, { type: 'error', code: 'LLM_FAILED', message: '실패' }),
    ]);
    expect(lastAssistant(state)).toMatchObject({ status: 'error', error: '실패' });
    expect(lastAssistant(state).steps[0]?.status).toBe('error');
    expect(state.isStreaming).toBe(false);
  });

  it('done 없이 스트림이 끝나면 끊김 문구, done 뒤의 stream-closed 는 무시', () => {
    const cut = run(createInitialState(SURVEY), [{ type: 'send', text: 'x' }, { type: 'stream-closed' }]);
    expect(lastAssistant(cut)).toMatchObject({ status: 'error', error: STREAM_CLOSED_MESSAGE });
    expect(assistantReducer(withPlan(), { type: 'stream-closed' })).toEqual(withPlan());
  });

  it('스트림을 열기 전 실패(503 등)는 그 턴의 오류로 표시한다', () => {
    const state = run(createInitialState(SURVEY), [{ type: 'send', text: 'x' }, { type: 'request-failed', message: '키 없음' }]);
    expect(lastAssistant(state)).toMatchObject({ status: 'error', error: '키 없음' });
    expect(state.isStreaming).toBe(false);
  });

  it('중지하면 받은 텍스트는 남기고 그 턴의 변경안은 버린다', () => {
    const state = run(createInitialState(SURVEY), [
      { type: 'send', text: 'x' },
      ...stream({ type: 'text-delta', delta: '앞부분' }, { type: 'result', intent: 'edit', plan: PLAN }),
      { type: 'stop' },
    ]);
    expect(lastAssistant(state)).toMatchObject({ status: 'stopped', text: '앞부분', plan: null, planStatus: null });
    expect(state.isStreaming).toBe(false);
  });
});

describe('assistantReducer: 변경안', () => {
  it('새 메시지를 보내면 이전 변경안은 stale 이 되어 적용할 수 없다', () => {
    const state = assistantReducer(withPlan(), { type: 'send', text: '다음 요청' });
    expect(state.entries.find((e) => e.kind === 'assistant')).toMatchObject({ planStatus: 'stale' });
    expect(pendingPlanEntry(state)).toBeNull();
  });

  it('적용에 성공하면 applied, 시스템 메시지와 편집 링크, 대상의 updatedAt 갱신', () => {
    const before = withPlan();
    const id = lastAssistant(before).id;
    const survey: AdminSurveyDetail = {
      ...SURVEY,
      description: '',
      createdAt: SURVEY.updatedAt,
      updatedAt: '2026-12-06T01:00:00.000Z',
      questions: [],
    };
    const state = run(before, [
      { type: 'plan-apply', entryId: id },
      { type: 'plan-applied', entryId: id, survey },
    ]);
    expect(lastAssistant(state).planStatus).toBe('applied');
    expect(state.entries.at(-2)).toEqual({
      kind: 'system',
      id: expect.any(String),
      text: '설문 #4에 적용했습니다 (변경 1건).',
      link: { href: '/admin/surveys/4/edit', label: '편집 화면에서 보기' },
    });
    expect(state.entries.at(-1)).toMatchObject({ kind: 'divider', reason: 'applied' });
    expect(state.target?.updatedAt).toBe('2026-12-06T01:00:00.000Z');
  });

  it('적용이 거절되면 failed 와 문구, 취소하면 cancelled', () => {
    const before = withPlan();
    const id = lastAssistant(before).id;
    expect(lastAssistant(assistantReducer(before, { type: 'plan-failed', entryId: id, message: '바뀜' }))).toMatchObject({
      planStatus: 'failed',
      error: '바뀜',
    });
    expect(lastAssistant(assistantReducer(before, { type: 'plan-cancel', entryId: id })).planStatus).toBe('cancelled');
  });

  it('pending 이 아닌 변경안은 적용 시작·취소를 무시한다', () => {
    const stale = assistantReducer(withPlan(), { type: 'send', text: 'x' });
    const id = stale.entries.find((e) => e.kind === 'assistant')?.id ?? '';
    expect(assistantReducer(stale, { type: 'plan-apply', entryId: id })).toEqual(stale);
    expect(assistantReducer(stale, { type: 'plan-cancel', entryId: id })).toEqual(stale);
  });
});

describe('대상 선택과 history', () => {
  it('목록 항목의 응답 수로 잠금을 정하고, 선택하면 시스템 메시지를 남긴다', () => {
    const target = contextFromListItem({
      id: 9,
      title: '샘플',
      status: 'published',
      questionCount: 4,
      responseCount: 3,
      updatedAt: SURVEY.updatedAt,
    });
    expect(target.isLocked).toBe(true);
    const state = assistantReducer(createInitialState(null), { type: 'select-target', target });
    expect(state.target?.id).toBe(9);
    expect(state.entries.at(-1)).toMatchObject({ kind: 'system', text: '대상 설문을 #9 샘플(으)로 바꿨습니다.' });
  });

  it(`history 는 텍스트가 있는 user·assistant 턴의 최근 ${ASSISTANT_HISTORY_MAX}개, 턴마다 ${ASSISTANT_MESSAGE_MAX}자`, () => {
    let state = createInitialState(SURVEY);
    for (let i = 0; i < 5; i += 1) {
      state = run(state, [
        { type: 'send', text: `질문 ${i}` },
        ...stream({ type: 'text-delta', delta: i === 4 ? 'x'.repeat(ASSISTANT_MESSAGE_MAX + 50) : `답 ${i}` }, { type: 'done', provider: null, model: null }),
      ]);
    }
    state = assistantReducer(state, { type: 'select-target', target: { ...SURVEY, id: 99 } });
    const history = buildHistory(state.entries);
    expect(history).toHaveLength(ASSISTANT_HISTORY_MAX);
    expect(history[0]).toEqual({ role: 'user', content: '질문 2' });
    expect(history.at(-1)?.content).toHaveLength(ASSISTANT_MESSAGE_MAX);
    expect(history.some((t) => t.content.includes('대상 설문'))).toBe(false);
  });
});

describe('describeChange', () => {
  it('diff 값을 화면 문구로 바꾼다 (번호는 변경 전 기준)', () => {
    expect(describeChange({ kind: 'option.delete', question: 3, option: 3, label: '모름' })).toEqual({
      kindLabel: '보기 삭제',
      tone: 'red',
      position: '3번 문항 · 3번 보기',
      before: '「모름」',
      after: '—',
    });
    expect(
      describeChange({
        kind: 'question.type',
        question: 2,
        title: '만족도',
        before: 'single_choice',
        after: 'scale',
        removedOptions: ['예', '아니오'],
        addedOptions: [],
      }),
    ).toMatchObject({ kindLabel: '유형 변경', before: '단일 선택', after: '척도 (1~5)' });
    expect(
      describeChange({ kind: 'question.add', to: 2, type: 'single_choice', title: '수강 방식', required: false, options: ['온라인', '오프라인'] }),
    ).toEqual({
      kindLabel: '문항 추가',
      tone: 'green',
      position: '추가 후 2번째',
      before: '—',
      after: '「수강 방식」 (단일 선택, 선택, 보기: 온라인, 오프라인)',
    });
    expect(describeChange({ kind: 'question.add', to: 5, type: 'scale', title: '추천 의향', required: true, options: [] })).toMatchObject({
      after: '「추천 의향」 (척도 (1~5), 필수)',
    });
    expect(describeChange({ kind: 'question.required', question: 1, title: 't', before: true, after: false })).toMatchObject({
      before: '필수',
      after: '선택',
    });
  });
});

describe('assistantReducer: restore (sessionStorage 복원)', () => {
  const OTHER: AssistantSurveyContext = { ...SURVEY, id: 7, title: '교육 만족도' };
  const restoreFrom = (saved: AssistantState, initialTarget: AssistantSurveyContext | null = null): AssistantState =>
    assistantReducer(createInitialState(initialTarget), {
      type: 'restore',
      entries: saved.entries,
      nextId: saved.nextId,
      target: saved.target,
    });

  it('대화·대상·nextId 를 되살리고, 적용 대기 중인 변경안은 그대로 적용할 수 있다', () => {
    const saved = withPlan();
    const state = restoreFrom(saved);
    expect(state.entries).toEqual(saved.entries);
    expect(state.target).toEqual(SURVEY);
    expect(state.nextId).toBe(saved.nextId);
    expect(state.isStreaming).toBe(false);
    expect(pendingPlanEntry(state)?.plan).toEqual(PLAN);
  });

  it('끊긴 턴은 중지됨으로 바꾸고 그 턴의 변경안과 진행 단계를 정리한다', () => {
    const saved = run(withPlan(), [
      { type: 'send', text: '2번 문항 지워줘' },
      ...stream({ type: 'status', step: 'planning', attempt: 1 }, { type: 'text-delta', delta: '2번 문항을' }),
    ]);
    const state = restoreFrom(saved);
    expect(state.isStreaming).toBe(false);
    expect(lastAssistant(state)).toMatchObject({ status: 'stopped', text: '2번 문항을', plan: null, planStatus: null });
    expect(lastAssistant(state).steps.every((s) => s.status !== 'running')).toBe(true);
  });

  it('적용 중이던 카드는 다시 적용할 수 있게 pending 으로 되돌린다 (이중 적용은 서버 baseUpdatedAt 이 막음)', () => {
    const planned = withPlan();
    const saved = assistantReducer(planned, { type: 'plan-apply', entryId: lastAssistant(planned).id });
    expect(lastAssistant(restoreFrom(saved)).planStatus).toBe('pending');
  });

  it('URL 의 대상이 복원한 대상과 다르면 URL 쪽으로 바꾸고 시스템 메시지를 남긴다', () => {
    const state = restoreFrom(withPlan(), OTHER);
    expect(state.target).toEqual(OTHER);
    expect(state.entries.at(-1)).toMatchObject({ kind: 'system', text: expect.stringContaining('#7') });
    // 이후에 만드는 항목 id 가 복원한 id 와 겹치지 않는다
    expect(new Set(state.entries.map((e) => e.id)).size).toBe(state.entries.length);
  });

  it('이미 대화가 있거나 복원할 내용이 없으면 상태를 바꾸지 않는다', () => {
    const current = withPlan();
    const restore: AssistantAction = { type: 'restore', entries: [], nextId: 9, target: OTHER };
    expect(assistantReducer(createInitialState(SURVEY), restore)).toEqual(createInitialState(SURVEY));
    expect(assistantReducer(current, { ...restore, entries: withPlan().entries })).toBe(current);
  });
});

describe('assistantReducer: 종료 구분선과 새 대화', () => {
  const appliedSurvey: AdminSurveyDetail = {
    ...SURVEY,
    description: '',
    createdAt: SURVEY.updatedAt,
    updatedAt: '2026-12-06T01:00:00.000Z',
    questions: [],
  };

  it('취소·중지하면 끝에 구분선을 붙이고, 구분선 앞 항목이 닫힌 구간이 된다', () => {
    const planned = withPlan();
    const cancelled = assistantReducer(planned, { type: 'plan-cancel', entryId: lastAssistant(planned).id });
    expect(cancelled.entries.at(-1)).toMatchObject({ kind: 'divider', reason: 'cancelled' });
    expect(closedBoundary(cancelled.entries)).toBe(cancelled.entries.length - 1);

    const stopped = run(cancelled, [{ type: 'send', text: '다른 요청' }, { type: 'stop' }]);
    expect(stopped.entries.at(-1)).toMatchObject({ kind: 'divider', reason: 'stopped' });
    expect(stopped.entries.filter((e) => e.kind === 'divider')).toHaveLength(2);
  });

  it('구분선 앞(닫힌 구간)의 카드는 적용·취소할 수 없다', () => {
    const planned = withPlan();
    const id = lastAssistant(planned).id;
    // 적용 대기 카드 뒤에 다른 구간이 닫힌 상황 (복원·과거 데이터 등)
    const closed: AssistantState = {
      ...planned,
      entries: [...planned.entries, { kind: 'divider', id: 'm99', reason: 'stopped' }],
      nextId: 100,
    };
    expect(assistantReducer(closed, { type: 'plan-apply', entryId: id })).toBe(closed);
    expect(assistantReducer(closed, { type: 'plan-cancel', entryId: id })).toBe(closed);
  });

  it('구분선은 연달아 붙지 않고, history 는 마지막 구분선 뒤부터 새로 시작한다', () => {
    const planned = withPlan();
    const id = lastAssistant(planned).id;
    const state = run(planned, [
      { type: 'plan-apply', entryId: id },
      { type: 'plan-applied', entryId: id, survey: appliedSurvey },
      { type: 'stop' },
    ]);
    expect(state.entries.filter((e) => e.kind === 'divider')).toHaveLength(1);
    expect(buildHistory(state.entries)).toEqual([]);

    // 구분선 뒤의 턴만 들어간다 (앞의 "1번 문항 3번 보기 지워줘" 턴은 빠짐)
    const next = run(state, [
      { type: 'send', text: '제목 바꿔줘' },
      ...stream({ type: 'text-delta', delta: '어떤 제목으로 바꿀까요?' }, { type: 'result', intent: 'clarify' }, { type: 'done', provider: null, model: null }),
    ]);
    expect(buildHistory(next.entries)).toEqual([
      { role: 'user', content: '제목 바꿔줘' },
      { role: 'assistant', content: '어떤 제목으로 바꿀까요?' },
    ]);
  });

  it('적용 중에는 isApplying 이 참이다 (입력창을 막는 기준)', () => {
    const planned = withPlan();
    expect(isApplying(planned)).toBe(false);
    expect(isApplying(assistantReducer(planned, { type: 'plan-apply', entryId: lastAssistant(planned).id }))).toBe(true);
  });

  it('복원할 때 끊긴 턴은 중지됨 구분선으로 닫는다', () => {
    const saved = run(withPlan(), [{ type: 'send', text: '2번 문항 지워줘' }]);
    const state = assistantReducer(createInitialState(null), {
      type: 'restore',
      entries: saved.entries,
      nextId: saved.nextId,
      target: saved.target,
    });
    expect(state.entries.at(-1)).toMatchObject({ kind: 'divider', reason: 'stopped' });
  });

  it('새 대화는 대상 설문만 남기고 대화를 비운다', () => {
    const state = assistantReducer(withPlan(), { type: 'reset' });
    expect(state).toEqual(createInitialState(SURVEY));
  });
});
