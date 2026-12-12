'use client';

import { LLM_PROVIDER_LABELS, type QuestionSummary, questionSummarySchema } from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { clientApi } from '@/lib/api/client';

type Props = {
  questionId: number;
  textCount: number;
  llmEnabled: boolean;
  initial: QuestionSummary | null;
};

/**
 * F-SUM: 주관식 요약. 요약은 일반 텍스트로만 렌더링한다(Markdown·HTML 미사용).
 * 실제로 응답한 Provider·모델을 함께 보여 줘 fallback 여부를 알 수 있게 한다.
 */
export function SummaryPanel({ questionId, textCount, llmEnabled, initial }: Props) {
  const showToast = useToast();
  const [summary, setSummary] = useState(initial);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!llmEnabled) {
    return (
      <Banner
        status="info"
        title="API 키가 등록된 LLM Provider가 없어 요약 기능이 꺼져 있습니다."
        description="서버 환경변수에 Claude 또는 ChatGPT 키를 넣으면 사용할 수 있습니다. 호출 순서는 설정 메뉴에서 정합니다."
      />
    );
  }

  async function generate() {
    setIsLoading(true);
    setError(null);
    const result = await clientApi(`/admin/questions/${questionId}/summary`, { method: 'POST' }, questionSummarySchema);
    setIsLoading(false);
    if (!result.ok) {
      // LLM_FAILED 여도 기존 요약은 그대로 둔다
      setError(result.error.message);
      showToast({ body: result.error.message, type: 'error' });
      return;
    }
    if (result.data) setSummary(result.data);
  }

  return (
    <VStack gap={3}>
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <HStack gap={2} vAlign="center">
          <Text type="label">AI 요약</Text>
          {summary?.isStale && (
            <Token label={`새 응답 ${summary.currentAnswerCount - summary.answerCount}건`} color="orange" size="sm" />
          )}
        </HStack>
        <Button
          label={summary ? '다시 요약' : '요약 만들기'}
          size="sm"
          variant={summary?.isStale || !summary ? 'primary' : 'secondary'}
          isLoading={isLoading}
          isDisabled={textCount === 0}
          onClick={generate}
        />
      </HStack>

      {error && <Banner status="error" title={error} />}
      {isLoading && !summary && (
        <HStack gap={2} vAlign="center">
          <Spinner size="sm" />
          <Text type="supporting" color="secondary">
            요약을 만들고 있습니다…
          </Text>
        </HStack>
      )}

      {summary ? (
        <VStack gap={2}>
          {/* 요약은 일반 텍스트. 줄바꿈만 줄 단위 Text 로 나눠 보여 준다 */}
          {summary.summary.split('\n').map((line, i) => (
            <Text key={i}>{line}</Text>
          ))}
          <Text type="supporting" color="secondary">
            {LLM_PROVIDER_LABELS[summary.provider]} · {summary.model} · 응답 {summary.answerCount}건 기준 ·{' '}
            <Timestamp value={summary.createdAt} format="date_time" />
          </Text>
        </VStack>
      ) : (
        !isLoading && (
          <Text type="supporting" color="secondary">
            {textCount === 0 ? '요약할 응답이 없습니다.' : '아직 요약이 없습니다. '}
            {textCount > 0 && <Link href="/admin/settings">LLM 우선순위 설정</Link>}
          </Text>
        )
      )}
    </VStack>
  );
}
