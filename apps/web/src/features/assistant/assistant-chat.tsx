'use client';

import {
  type AdminSurveyListItem,
  adminSurveyDetailSchema,
  ASSISTANT_MESSAGE_MAX,
  assistantStreamEventSchema,
  type AssistantSurveyContext,
} from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import {
  ChatComposer,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatSystemMessage,
  ChatToolCalls,
} from '@astryxdesign/core/Chat';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useReducer, useRef, useState } from 'react';
import { clientApi } from '@/lib/api/client';
import { postEventStream } from '@/lib/api/event-stream';
import {
  type AssistantEntry,
  assistantReducer,
  buildHistory,
  type ChatEntry,
  closedBoundary,
  contextFromListItem,
  createInitialState,
  type DividerReason,
  isApplying,
} from './assistant-state';
import { clearChat, loadChat, saveChat } from './assistant-storage';
import { PlanCard } from './plan-card';
import { TargetPicker } from './target-picker';

const CONNECTION_LOST = '연결이 끊겼습니다. 다시 시도해 주세요.';

const DIVIDER_LABELS: Record<DividerReason, string> = {
  applied: '적용 완료',
  cancelled: '변경안 취소',
  stopped: '중지됨',
};

function examplesFor(target: AssistantSurveyContext | null): string[] {
  const id = target?.id ?? 4;
  return [
    `id ${id}인 설문의 1번째 문항에서 3번 보기 지워줘`,
    `id ${id}인 설문의 2번째 문항 유형을 척도로 변경해줘`,
    `id ${id}인 설문의 1번 문항 제목을 "온보딩 기간은 어땠나요?"로 바꿔줘`,
  ];
}

/** 모델 텍스트는 일반 텍스트로만 렌더링한다 (Markdown·HTML 금지). 줄바꿈은 줄 단위 Text 로. */
function PlainText({ text }: { text: string }) {
  return (
    <VStack gap={0.5}>
      {text.split('\n').map((line, index) => (
        // 줄 순서가 곧 정체성이라 index key 가 안전하다(스트리밍 중 앞줄은 바뀌지 않음)
        <Text key={index}>{line || ' '}</Text>
      ))}
    </VStack>
  );
}

function AssistantMessage({
  entry,
  isClosed,
  onApply,
  onCancel,
}: {
  entry: AssistantEntry;
  isClosed: boolean;
  onApply: (entry: AssistantEntry) => void;
  onCancel: (entry: AssistantEntry) => void;
}) {
  return (
    <ChatMessage sender="assistant" name="어시스턴트">
      {entry.steps.length > 0 && (
        <ChatMessageBubble variant="ghost">
          <ChatToolCalls
            label={entry.status === 'loading' ? '진행 중' : '진행 단계'}
            calls={entry.steps.map((step) => ({ key: step.key, name: step.label, status: step.status }))}
          />
        </ChatMessageBubble>
      )}
      {entry.status === 'loading' && !entry.text && (
        <ChatMessageBubble variant="ghost">
          <HStack gap={2} vAlign="center">
            <Spinner size="sm" aria-label="변경안을 만드는 중" />
            <Text color="secondary">변경안을 만드는 중…</Text>
          </HStack>
        </ChatMessageBubble>
      )}
      {entry.text && (
        <ChatMessageBubble variant="ghost">
          <PlainText text={entry.text} />
        </ChatMessageBubble>
      )}
      {entry.status === 'stopped' && (
        <ChatMessageBubble variant="ghost">
          <Text type="supporting" color="secondary">
            중지됨
          </Text>
        </ChatMessageBubble>
      )}
      {entry.status === 'error' && entry.error && (
        <ChatMessageBubble variant="ghost" width="100%">
          <Banner status="error" title={entry.error} />
        </ChatMessageBubble>
      )}
      {entry.plan && entry.planStatus && (
        <ChatMessageBubble variant="ghost" width="100%">
          <PlanCard
            plan={entry.plan}
            status={entry.planStatus}
            error={entry.status === 'error' ? null : entry.error}
            isReadOnly={isClosed}
            onApply={() => onApply(entry)}
            onCancel={() => onCancel(entry)}
          />
        </ChatMessageBubble>
      )}
    </ChatMessage>
  );
}

function SystemMessage({ entry }: { entry: Extract<ChatEntry, { kind: 'system' }> }) {
  return (
    <ChatSystemMessage>
      {entry.text}
      {entry.link && (
        <>
          {' '}
          <Link href={entry.link.href}>{entry.link.label}</Link>
        </>
      )}
    </ChatSystemMessage>
  );
}

type Props = {
  /** sessionStorage 키를 사용자별로 나눈다 */
  userId: number;
  surveys: readonly AdminSurveyListItem[];
  initialTarget: AssistantSurveyContext | null;
};

/** F-AST-1~2 채팅 화면 (docs/ASSISTANT_DESIGN.md 7장). LLM 키가 있을 때만 렌더링된다. */
export function AssistantChat({ userId, surveys, initialTarget }: Props) {
  const [state, dispatch] = useReducer(assistantReducer, initialTarget, createInitialState);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  // 서버 렌더링과 맞추려고 첫 렌더링은 빈 대화이고, 마운트 직후 탭에 보관한 대화를 되살린다
  useEffect(() => {
    const saved = loadChat(userId);
    if (saved) {
      const fresh = saved.target ? surveys.find((item) => item.id === saved.target?.id) : undefined;
      dispatch({
        type: 'restore',
        entries: saved.entries,
        nextId: saved.nextId,
        target: fresh ? contextFromListItem(fresh) : saved.target,
      });
    }
    // 마운트 때 한 번만 복원한다 (이후 목록이 바뀌어도 대화를 다시 읽지 않음)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 복원 전의 빈 대화는 saveChat 이 쓰지 않으므로 보관한 대화를 덮어쓰지 않는다
  useEffect(() => saveChat(userId, state), [userId, state]);

  const isBusy = state.isStreaming || isApplying(state);
  const boundary = closedBoundary(state.entries);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || isBusy) return;
    if (text.length > ASSISTANT_MESSAGE_MAX) {
      setDraftError(`메시지는 ${ASSISTANT_MESSAGE_MAX}자 이하로 입력해 주세요.`);
      return;
    }
    setDraftError(null);
    setDraft('');
    const history = buildHistory(state.entries);
    dispatch({ type: 'send', text });

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const result = await postEventStream(
        '/admin/assistant/messages',
        { message: text, surveyId: state.target?.id ?? null, history },
        assistantStreamEventSchema,
        controller.signal,
      );
      if (!result.ok) {
        dispatch({ type: 'request-failed', message: result.error.message });
        return;
      }
      for await (const event of result.events) dispatch({ type: 'stream', event });
      dispatch({ type: 'stream-closed' });
    } catch {
      // 중지(abort)는 stop 액션이 이미 처리했다
      if (!controller.signal.aborted) dispatch({ type: 'request-failed', message: CONNECTION_LOST });
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    dispatch({ type: 'stop' });
  };

  const apply = async (entry: AssistantEntry) => {
    if (!entry.plan) return;
    dispatch({ type: 'plan-apply', entryId: entry.id });
    const { surveyId, baseUpdatedAt, operations } = entry.plan;
    const result = await clientApi(
      '/admin/assistant/apply',
      { method: 'POST', body: { surveyId, baseUpdatedAt, operations } },
      adminSurveyDetailSchema,
    );
    if (result.ok && result.data) dispatch({ type: 'plan-applied', entryId: entry.id, survey: result.data });
    else dispatch({ type: 'plan-failed', entryId: entry.id, message: result.ok ? CONNECTION_LOST : result.error.message });
  };

  const select = (survey: AdminSurveyListItem) => dispatch({ type: 'select-target', target: contextFromListItem(survey) });

  const reset = () => {
    clearChat(userId);
    setDraftError(null);
    dispatch({ type: 'reset' });
  };

  return (
    <VStack gap={4}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <TargetPicker surveys={surveys} target={state.target} isDisabled={state.isStreaming} onSelect={select} />
        <Button
          label="새 대화"
          variant="secondary"
          size="sm"
          isDisabled={isBusy || state.entries.length === 0}
          onClick={reset}
        />
      </HStack>
      <ChatLayout
        density="balanced"
        composer={
          <ChatComposer
            value={draft}
            onChange={(value) => {
              setDraft(value);
              if (draftError) setDraftError(null);
            }}
            onSubmit={(value) => void send(value)}
            isStopShown={state.isStreaming}
            isDisabled={isApplying(state)}
            onStop={stop}
            placeholder="무엇을 바꿀까요? 예: 2번 문항을 척도로 바꿔줘"
            status={draftError ? { type: 'error', message: draftError } : undefined}
          />
        }>
        <ChatMessageList
          isStreaming={state.isStreaming}
          emptyState={
            <EmptyState
              title="기존 설문을 채팅으로 고쳐 보세요"
              description="보기 삭제·문구 변경, 문항 삭제·유형 변경·순서 이동, 제목·설명 변경을 제안합니다. 제안은 [적용]을 눌러야 저장됩니다."
              actions={
                <VStack gap={2} hAlign="center">
                  {examplesFor(state.target).map((example) => (
                    <Button key={example} label={example} variant="secondary" size="sm" onClick={() => setDraft(example)} />
                  ))}
                </VStack>
              }
            />
          }>
          {state.entries.map((entry, index) => {
            switch (entry.kind) {
              case 'user':
                return (
                  <ChatMessage key={entry.id} sender="user">
                    <ChatMessageBubble>
                      <PlainText text={entry.text} />
                    </ChatMessageBubble>
                  </ChatMessage>
                );
              case 'assistant':
                return (
                  <AssistantMessage
                    key={entry.id}
                    entry={entry}
                    isClosed={index < boundary}
                    onApply={(e) => void apply(e)}
                    onCancel={(e) => dispatch({ type: 'plan-cancel', entryId: e.id })}
                  />
                );
              case 'system':
                return <SystemMessage key={entry.id} entry={entry} />;
              case 'divider':
                return <Divider key={entry.id} label={DIVIDER_LABELS[entry.reason]} />;
              default:
                return entry satisfies never;
            }
          })}
        </ChatMessageList>
      </ChatLayout>
    </VStack>
  );
}
