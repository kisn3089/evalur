import {
  type AdminSurveyDetail,
  type AdminSurveyListItem,
  ASSISTANT_HISTORY_MAX,
  ASSISTANT_MESSAGE_MAX,
  type AssistantIntent,
  type AssistantPlanView,
  type AssistantStreamEvent,
  type AssistantSurveyContext,
  type AssistantTurn,
} from '@survey/shared';

/*
 * 편집 어시스턴트 채팅 상태 (docs/ASSISTANT_DESIGN.md 7.2). 순수 함수.
 * 스트림 이벤트는 받은 그대로 { type: 'stream', event } 로 넣는다 — 화면은 이 상태만 보고 그린다.
 */

export type StepStatus = 'running' | 'complete' | 'error';
export type AssistantStep = { key: string; label: string; status: StepStatus };

/**
 * 변경안 카드 상태. 적용할 수 있는 것은 pending 하나뿐이다.
 * stale: 새 메시지를 보내 더는 적용할 수 없음 / failed: apply 가 409·422 로 거절됨
 */
export type PlanStatus = 'pending' | 'applying' | 'applied' | 'cancelled' | 'stale' | 'failed';

export type AssistantEntryStatus = 'loading' | 'streaming' | 'done' | 'stopped' | 'error';

export type ChatEntry =
  | { kind: 'user'; id: string; text: string }
  | {
      kind: 'assistant';
      id: string;
      text: string;
      status: AssistantEntryStatus;
      steps: AssistantStep[];
      intent: AssistantIntent | null;
      plan: AssistantPlanView | null;
      planStatus: PlanStatus | null;
      /** 스트림 오류 또는 apply 오류 문구 */
      error: string | null;
    }
  | { kind: 'system'; id: string; text: string; link?: { href: string; label: string } }
  /** 적용·취소·중지로 끝난 구간의 끝. 이보다 앞의 항목은 닫힌 구간이다 */
  | { kind: 'divider'; id: string; reason: DividerReason };

export type DividerReason = 'applied' | 'cancelled' | 'stopped';

export type AssistantEntry = Extract<ChatEntry, { kind: 'assistant' }>;

export type AssistantState = {
  entries: ChatEntry[];
  target: AssistantSurveyContext | null;
  isStreaming: boolean;
  /** id 를 순수하게 만들려고 상태에 둔다 */
  nextId: number;
};

export type AssistantAction =
  | { type: 'send'; text: string }
  | { type: 'stream'; event: AssistantStreamEvent }
  /** 스트림이 done/error 없이 끝남 */
  | { type: 'stream-closed' }
  /** 스트림을 열기 전에 실패(400·404·503 등)하거나 연결이 끊김 */
  | { type: 'request-failed'; message: string }
  | { type: 'stop' }
  | { type: 'select-target'; target: AssistantSurveyContext }
  | { type: 'plan-apply'; entryId: string }
  | { type: 'plan-applied'; entryId: string; survey: AdminSurveyDetail }
  | { type: 'plan-failed'; entryId: string; message: string }
  | { type: 'plan-cancel'; entryId: string }
  /** [새 대화]: 대상 설문만 남기고 비운다 */
  | { type: 'reset' }
  /** sessionStorage 에 보관한 대화를 마운트 직후 되살림. target 은 저장값(최신 목록으로 갱신한 것) */
  | { type: 'restore'; entries: ChatEntry[]; nextId: number; target: AssistantSurveyContext | null };

const STEP_LABELS = { planning: '변경안 만들기', validating: '변경안 검증', retrying: '다시 시도' } as const;

export const STREAM_CLOSED_MESSAGE = '응답이 중간에 끊겼습니다. 다시 시도해 주세요.';

/** 목록 항목을 대상 설문 정보로. 잠금은 응답 수로 판단한다(SPEC 3.3). */
export function contextFromListItem(item: AdminSurveyListItem): AssistantSurveyContext {
  return {
    id: item.id,
    title: item.title,
    status: item.status,
    isLocked: item.responseCount > 0,
    responseCount: item.responseCount,
    updatedAt: item.updatedAt,
  };
}

export function createInitialState(target: AssistantSurveyContext | null): AssistantState {
  return { entries: [], target, isStreaming: false, nextId: 1 };
}

/**
 * 요청에 함께 보낼 최근 대화 (ASSISTANT_HISTORY_MAX 턴, 턴마다 ASSISTANT_MESSAGE_MAX 자).
 * 마지막 구분선 뒤부터만 보낸다 — 적용·취소·중지로 끝난 구간의 대화가 새 요청의 해석에 섞이지 않게.
 */
export function buildHistory(entries: readonly ChatEntry[]): AssistantTurn[] {
  const open = entries.slice(entries.findLastIndex((e) => e.kind === 'divider') + 1);
  const turns = open.flatMap((entry): AssistantTurn[] => {
    if (entry.kind === 'system' || entry.kind === 'divider') return [];
    const content = entry.text.trim().slice(0, ASSISTANT_MESSAGE_MAX).trim();
    if (!content) return [];
    return [{ role: entry.kind === 'user' ? 'user' : 'assistant', content }];
  });
  return turns.slice(-ASSISTANT_HISTORY_MAX);
}

/** 적용할 수 있는 변경안이 있는 항목 (최신 하나뿐) */
export function pendingPlanEntry(state: AssistantState): AssistantEntry | null {
  for (const entry of state.entries) {
    if (entry.kind === 'assistant' && entry.planStatus === 'pending') return entry;
  }
  return null;
}

/** 마지막 구분선의 위치. 이보다 앞(index < 반환값)의 항목은 닫힌 구간이라 버튼을 쓸 수 없다. 없으면 -1 */
export function closedBoundary(entries: readonly ChatEntry[]): number {
  return entries.findLastIndex((e) => e.kind === 'divider');
}

const isClosed = (state: AssistantState, id: string) =>
  state.entries.findIndex((e) => e.id === id) < closedBoundary(state.entries);

/** 적용 요청이 진행 중인지. 이때는 새 메시지를 막는다(적용 결과가 항상 대화 끝에 붙도록) */
export function isApplying(state: AssistantState): boolean {
  return state.entries.some((e) => e.kind === 'assistant' && e.planStatus === 'applying');
}

/** 대화 끝에 구분선을 붙인다. 빈 대화이거나 이미 구분선으로 끝나면 그대로 */
function appendDivider(state: AssistantState, reason: DividerReason): AssistantState {
  const last = state.entries.at(-1);
  if (!last || last.kind === 'divider') return state;
  return {
    ...state,
    entries: [...state.entries, { kind: 'divider', id: `m${state.nextId}`, reason }],
    nextId: state.nextId + 1,
  };
}

function lastAssistantIndex(entries: readonly ChatEntry[]): number {
  return entries.findLastIndex((e) => e.kind === 'assistant');
}

/** 마지막 assistant 항목만 바꾼다 (스트림 이벤트는 항상 진행 중인 턴에 해당) */
function updateCurrent(state: AssistantState, update: (entry: AssistantEntry) => AssistantEntry): AssistantState {
  const index = lastAssistantIndex(state.entries);
  const entry = state.entries[index];
  if (entry?.kind !== 'assistant') return state;
  const entries = [...state.entries];
  entries[index] = update(entry);
  return { ...state, entries };
}

function updateEntry(state: AssistantState, id: string, update: (entry: AssistantEntry) => AssistantEntry): AssistantState {
  return {
    ...state,
    entries: state.entries.map((e) => (e.kind === 'assistant' && e.id === id ? update(e) : e)),
  };
}

const finishSteps = (steps: readonly AssistantStep[], status: StepStatus): AssistantStep[] =>
  steps.map((s) => (s.status === 'running' ? { ...s, status } : s));

/** 복원한 항목 정리: 탭을 떠나며 끊긴 턴은 중지됨으로, 적용 중이던 카드는 다시 적용할 수 있게 */
function settleRestored(entry: ChatEntry): ChatEntry {
  if (entry.kind !== 'assistant') return entry;
  const steps = finishSteps(entry.steps, 'error');
  if (entry.status === 'loading' || entry.status === 'streaming') {
    return { ...entry, status: 'stopped', plan: null, planStatus: null, steps };
  }
  // 이미 적용됐다면 다시 적용해도 서버가 baseUpdatedAt 비교로 409 SURVEY_CHANGED 를 돌려준다
  return { ...entry, planStatus: entry.planStatus === 'applying' ? 'pending' : entry.planStatus, steps };
}

function systemEntry(state: AssistantState, text: string, link?: { href: string; label: string }): [ChatEntry, number] {
  return [{ kind: 'system', id: `m${state.nextId}`, text, ...(link ? { link } : {}) }, state.nextId + 1];
}

function onStreamEvent(state: AssistantState, event: AssistantStreamEvent): AssistantState {
  switch (event.type) {
    case 'context': {
      if (state.target?.id === event.survey.id) return { ...state, target: event.survey };
      // 대상이 바뀌면 진행 중인 답변 바로 앞에 알린다
      const [entry, nextId] = systemEntry(state, `대상 설문: #${event.survey.id} ${event.survey.title}`);
      const entries = [...state.entries];
      const index = lastAssistantIndex(entries);
      entries.splice(index === -1 ? entries.length : index, 0, entry);
      return { ...state, entries, target: event.survey, nextId };
    }
    case 'status':
      return updateCurrent(state, (entry) => ({
        ...entry,
        steps: [
          ...finishSteps(entry.steps, 'complete'),
          { key: `${event.step}-${event.attempt}`, label: STEP_LABELS[event.step], status: 'running' },
        ],
      }));
    case 'text-delta':
      return updateCurrent(state, (entry) => ({
        ...entry,
        text: entry.text + event.delta,
        status: 'streaming',
        steps: finishSteps(entry.steps, 'complete'),
      }));
    case 'result':
      return updateCurrent(state, (entry) => ({
        ...entry,
        intent: event.intent,
        plan: event.plan ?? null,
        planStatus: event.plan ? 'pending' : null,
      }));
    case 'error':
      return {
        ...updateCurrent(state, (entry) => ({
          ...entry,
          status: 'error',
          error: event.message,
          steps: finishSteps(entry.steps, 'error'),
        })),
        isStreaming: false,
      };
    case 'done':
      return {
        ...updateCurrent(state, (entry) => ({ ...entry, status: 'done', steps: finishSteps(entry.steps, 'complete') })),
        isStreaming: false,
      };
    default:
      return event satisfies never;
  }
}

export function assistantReducer(state: AssistantState, action: AssistantAction): AssistantState {
  switch (action.type) {
    case 'send': {
      // 새 요청을 보내면 이전 변경안은 더 이상 적용할 수 없다 (pendingPlan 은 하나뿐)
      const entries: ChatEntry[] = state.entries.map((e) =>
        e.kind === 'assistant' && e.planStatus === 'pending' ? { ...e, planStatus: 'stale' } : e,
      );
      entries.push(
        { kind: 'user', id: `m${state.nextId}`, text: action.text },
        {
          kind: 'assistant',
          id: `m${state.nextId + 1}`,
          text: '',
          status: 'loading',
          steps: [],
          intent: null,
          plan: null,
          planStatus: null,
          error: null,
        },
      );
      return { ...state, entries, isStreaming: true, nextId: state.nextId + 2 };
    }
    case 'stream':
      return onStreamEvent(state, action.event);
    case 'stream-closed': {
      if (!state.isStreaming) return state;
      return {
        ...updateCurrent(state, (entry) => ({
          ...entry,
          status: 'error',
          error: STREAM_CLOSED_MESSAGE,
          steps: finishSteps(entry.steps, 'error'),
        })),
        isStreaming: false,
      };
    }
    case 'request-failed':
      return {
        ...updateCurrent(state, (entry) => ({
          ...entry,
          status: 'error',
          error: action.message,
          steps: finishSteps(entry.steps, 'error'),
        })),
        isStreaming: false,
      };
    case 'stop':
      if (!state.isStreaming) return state;
      // 받은 텍스트는 남기고 그 턴의 변경안은 버린다
      return appendDivider(
        {
          ...updateCurrent(state, (entry) => ({
            ...entry,
            status: 'stopped',
            plan: null,
            planStatus: null,
            steps: finishSteps(entry.steps, 'error'),
          })),
          isStreaming: false,
        },
        'stopped',
      );
    case 'select-target': {
      if (state.target?.id === action.target.id) return { ...state, target: action.target };
      const [entry, nextId] = systemEntry(state, `대상 설문을 #${action.target.id} ${action.target.title}(으)로 바꿨습니다.`);
      return { ...state, entries: [...state.entries, entry], target: action.target, nextId };
    }
    case 'plan-apply':
      if (isClosed(state, action.entryId)) return state;
      return updateEntry(state, action.entryId, (entry) =>
        entry.planStatus === 'pending' ? { ...entry, planStatus: 'applying', error: null } : entry,
      );
    case 'plan-applied': {
      const applied = state.entries.find((e) => e.kind === 'assistant' && e.id === action.entryId);
      const count = applied?.kind === 'assistant' ? (applied.plan?.changes.length ?? 0) : 0;
      const { survey } = action;
      const [entry, nextId] = systemEntry(state, `설문 #${survey.id}에 적용했습니다 (변경 ${count}건).`, {
        href: `/admin/surveys/${survey.id}/edit`,
        label: '편집 화면에서 보기',
      });
      const next = updateEntry(state, action.entryId, (e) => ({ ...e, planStatus: 'applied' }));
      const withMessage: AssistantState = {
        ...next,
        entries: [...next.entries, entry],
        nextId,
        target: {
          id: survey.id,
          title: survey.title,
          status: survey.status,
          isLocked: survey.isLocked,
          responseCount: survey.responseCount,
          updatedAt: survey.updatedAt,
        },
      };
      return appendDivider(withMessage, 'applied');
    }
    case 'plan-failed':
      return updateEntry(state, action.entryId, (entry) => ({ ...entry, planStatus: 'failed', error: action.message }));
    case 'plan-cancel': {
      const target = state.entries.find((e) => e.kind === 'assistant' && e.id === action.entryId);
      if (target?.kind !== 'assistant' || target.planStatus !== 'pending' || isClosed(state, action.entryId)) return state;
      return appendDivider(
        updateEntry(state, action.entryId, (entry) => ({ ...entry, planStatus: 'cancelled' })),
        'cancelled',
      );
    }
    case 'reset':
      return createInitialState(state.target);
    case 'restore': {
      // 마운트 직후 한 번만 의미가 있다. 이미 대화가 있으면 덮어쓰지 않는다
      if (state.entries.length > 0 || action.entries.length === 0) return state;
      const settled: AssistantState = {
        ...state,
        entries: action.entries.map(settleRestored),
        nextId: Math.max(state.nextId, action.nextId),
        isStreaming: false,
        target: action.target ?? state.target,
      };
      // 탭을 떠나며 끊긴 턴은 중지와 같으므로 구분선으로 닫는다
      const wasInterrupted = action.entries.some(
        (e) => e.kind === 'assistant' && (e.status === 'loading' || e.status === 'streaming'),
      );
      const restored = wasInterrupted ? appendDivider(settled, 'stopped') : settled;
      // URL 의 ?surveyId(state.target)가 복원한 대상과 다르면 URL 쪽을 따른다
      if (state.target && action.target && state.target.id !== action.target.id) {
        return assistantReducer(restored, { type: 'select-target', target: state.target });
      }
      return restored;
    }
    default:
      return action satisfies never;
  }
}
