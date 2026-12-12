'use client';

import {
  LLM_PROVIDER_LABELS,
  type LlmProviderOrder,
  type LlmSettingsView,
  llmSettingsViewSchema,
} from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { clientApi } from '@/lib/api/client';
import { moveProvider, sameOrder } from './provider-order';

/**
 * F-SUM-3: LLM Provider 우선순위 설정.
 * 키는 서버 환경변수로만 관리하고 여기서는 등록 여부만 보여 준다. 순서만 저장한다.
 */
export function LlmSettingsForm({ initial }: { initial: LlmSettingsView }) {
  const router = useRouter();
  const showToast = useToast();
  const [saved, setSaved] = useState(initial);
  const [order, setOrder] = useState<LlmProviderOrder>(initial.providerOrder);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const statusOf = (id: LlmProviderOrder[number]) => saved.providers.find((p) => p.provider === id);
  const isChanged = !sameOrder(order, saved.providerOrder);
  // 화면에서 바꾼 순서 기준으로 "실제로 호출될 순서"를 미리 보여 준다
  const activeOrder = order.filter((id) => statusOf(id)?.isConfigured);

  async function save() {
    setIsSaving(true);
    setError(null);
    const result = await clientApi('/admin/settings/llm', { method: 'PUT', body: { providerOrder: order } }, llmSettingsViewSchema);
    setIsSaving(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    if (result.data) {
      setSaved(result.data);
      setOrder(result.data.providerOrder);
    }
    showToast({ body: 'LLM 우선순위를 저장했습니다.' });
    router.refresh();
  }

  return (
    <VStack gap={5}>
      {error && <Banner status="error" title={error} />}
      {saved.activeOrder.length === 0 && (
        <Banner
          status="warning"
          title="API 키가 등록된 Provider가 없어 주관식 요약 기능이 꺼져 있습니다."
          description="서버 환경변수 ANTHROPIC_API_KEY 또는 OPENAI_API_KEY를 설정하면 켜집니다. 나머지 기능은 그대로 사용할 수 있습니다."
        />
      )}

      <Card padding={5}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Text type="label">요약 Provider 우선순위</Text>
            <Text type="supporting" color="secondary">
              위에서부터 차례로 호출하고, 실패하면 다음 Provider로 넘어갑니다. API 키가 없는 Provider는 건너뜁니다.
            </Text>
          </VStack>

          <List hasDividers listStyle="decimal">
            {order.map((id, index) => {
              const status = statusOf(id);
              return (
                <ListItem
                  key={id}
                  label={LLM_PROVIDER_LABELS[id]}
                  description={status?.model ? `모델: ${status.model}` : undefined}
                  endContent={
                    <HStack gap={2} vAlign="center">
                      {status?.isConfigured ? (
                        <Token label="키 등록됨" color="green" size="sm" />
                      ) : (
                        <Token label="키 없음 · 건너뜀" color="gray" size="sm" />
                      )}
                      <IconButton
                        label={`${LLM_PROVIDER_LABELS[id]} 우선순위 올리기`}
                        icon={<Icon icon="arrowUp" />}
                        variant="ghost"
                        size="sm"
                        isDisabled={index === 0 || isSaving}
                        onClick={() => setOrder((o) => moveProvider(o, index, -1))}
                      />
                      <IconButton
                        label={`${LLM_PROVIDER_LABELS[id]} 우선순위 내리기`}
                        icon={<Icon icon="arrowDown" />}
                        variant="ghost"
                        size="sm"
                        isDisabled={index === order.length - 1 || isSaving}
                        onClick={() => setOrder((o) => moveProvider(o, index, 1))}
                      />
                    </HStack>
                  }
                />
              );
            })}
          </List>

          <Text type="supporting" color="secondary">
            실제 호출 순서:{' '}
            {activeOrder.length > 0 ? activeOrder.map((id) => LLM_PROVIDER_LABELS[id]).join(' → ') : '없음 (요약 비활성)'}
          </Text>

          <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
            <Text type="supporting" color="secondary">
              {saved.updatedAt ? (
                <>
                  마지막 변경: <Timestamp value={saved.updatedAt} format="date_time" />
                </>
              ) : (
                '기본 순서(Claude 우선)를 사용 중입니다.'
              )}
            </Text>
            <HStack gap={2}>
              <Button label="되돌리기" variant="ghost" isDisabled={!isChanged || isSaving} onClick={() => setOrder(saved.providerOrder)} />
              <Button label="저장" variant="primary" isLoading={isSaving} isDisabled={!isChanged} onClick={save} />
            </HStack>
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
