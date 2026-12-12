'use client';

import { Button } from '@astryxdesign/core/Button';
import { ChatComposer, ChatMessage, ChatMessageBubble, ChatMessageList } from '@astryxdesign/core/Chat';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Overlay } from '@astryxdesign/core/Overlay';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';

/**
 * LLM 키가 없을 때 (ASSISTANT_DESIGN 7.3). 프롬프트 입력 자체를 막는다:
 * 채팅 화면은 inert 미리보기로만 두고 스크림으로 덮는다. /messages 는 호출하지 않는다.
 * ChatLayout 의 composer 는 화면 하단에 고정되어 Overlay 밖으로 빠져나가므로 쓰지 않는다.
 */
export function AssistantDisabled() {
  return (
    <Overlay
      scrim="light"
      align="center"
      data-testid="assistant-disabled"
      content={
        <EmptyState
          title="LLM API 키 등록이 필요합니다"
          description="루트 .env 에 ANTHROPIC_API_KEY 또는 OPENAI_API_KEY 를 넣고 docker compose up 으로 다시 시작하면 편집 어시스턴트를 쓸 수 있습니다."
          actions={<Button label="LLM 설정 보기" variant="primary" href="/admin/settings" />}
        />
      }>
      <VStack gap={4} inert>
        <ChatMessageList>
          <ChatMessage sender="user">
            <ChatMessageBubble>
              <Text>id 4인 설문의 1번째 문항에서 3번 보기 지워줘</Text>
            </ChatMessageBubble>
          </ChatMessage>
          <ChatMessage sender="assistant" name="어시스턴트">
            <ChatMessageBubble variant="ghost">
              <Text>1번 문항의 3번 보기를 삭제하는 변경안입니다. 확인 후 [적용]을 눌러 주세요.</Text>
            </ChatMessageBubble>
          </ChatMessage>
        </ChatMessageList>
        {/* 안내가 대화와 입력창 사이 빈 영역에 놓이도록 높이를 둔다 */}
        <VStack minHeight="36vh" />
        <ChatComposer value="" onChange={() => {}} onSubmit={() => {}} isDisabled placeholder="LLM API 키 등록이 필요합니다" />
      </VStack>
    </Overlay>
  );
}
