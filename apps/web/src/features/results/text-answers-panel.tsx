'use client';

import { type TextAnswerPage, textAnswerPageSchema } from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { List, ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useState } from 'react';
import { clientApi } from '@/lib/api/client';

/** F-STAT-3: 주관식 원문. 펼칠 때 첫 페이지를 불러오고 "더 보기"로 커서 페이지를 잇는다. */
export function TextAnswersPanel({ questionId, textCount }: { questionId: number; textCount: number }) {
  const [items, setItems] = useState<TextAnswerPage['items']>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (cursor: number | null) => {
      setIsLoading(true);
      setError(null);
      const query = cursor === null ? '' : `?cursor=${cursor}`;
      const result = await clientApi(`/admin/questions/${questionId}/text-answers${query}`, { method: 'GET' }, textAnswerPageSchema);
      setIsLoading(false);
      if (!result.ok || !result.data) {
        setError(result.ok ? '원문을 읽지 못했습니다.' : result.error.message);
        return;
      }
      const page = result.data;
      setItems((prev) => (cursor === null ? page.items : [...prev, ...page.items]));
      setNextCursor(page.nextCursor);
      setIsLoaded(true);
    },
    [questionId],
  );

  return (
    <Collapsible
      defaultIsOpen={false}
      trigger={<Text type="label">응답 원문 {textCount}건</Text>}
      onOpenChange={(isOpen) => {
        if (isOpen && !isLoaded && !isLoading && textCount > 0) void load(null);
      }}
    >
      <VStack gap={3}>
        {error && <Banner status="error" title={error} />}
        {textCount === 0 ? (
          <Text type="supporting" color="secondary">
            아직 응답이 없습니다.
          </Text>
        ) : (
          <List hasDividers density="compact">
            {/* 원문은 일반 텍스트로만 렌더링 (XSS 방지) */}
            {items.map((item) => (
              <ListItem
                key={item.id}
                label={<Text>{item.text}</Text>}
                description={<Timestamp value={item.submittedAt} format="date_time" />}
              />
            ))}
          </List>
        )}
        {isLoading && <Spinner size="sm" />}
        {nextCursor !== null && !isLoading && (
          <Button label="더 보기" variant="ghost" size="sm" onClick={() => void load(nextCursor)} />
        )}
      </VStack>
    </Collapsible>
  );
}
