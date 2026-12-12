'use client';

import { type QuestionStat, type QuestionSummary, SCALE_MAX, SCALE_MIN } from '@survey/shared';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { QUESTION_TYPE_LABELS } from '@/features/survey-editor/editor-state';
import { answerRate, formatOptionValue, scaleBarMax } from './format';
import { SummaryPanel } from './summary-panel';
import { TextAnswersPanel } from './text-answers-panel';

type Props = {
  stat: QuestionStat;
  totalResponses: number;
  llmEnabled: boolean;
  summary: QuestionSummary | null;
};

/** 문항 하나의 집계 (sp_survey_stats 결과 그대로) */
export function QuestionStatCard({ stat, totalResponses, llmEnabled, summary }: Props) {
  return (
    <Card padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              {stat.position}번
            </Text>
            <Token label={QUESTION_TYPE_LABELS[stat.type]} size="sm" />
            {stat.type === 'multiple_choice' && (
              <InfoTip label="복수 응답 안내" content="복수 응답 문항이라 비율의 합이 100%를 넘을 수 있습니다. 비율의 분모는 이 문항에 답한 응답 수입니다." />
            )}
          </HStack>
          <Heading level={3}>{stat.title}</Heading>
          <Text type="supporting" color="secondary">
            응답 {stat.answeredCount}건 ({answerRate(stat, totalResponses)}%)
          </Text>
        </VStack>

        {stat.options && (
          <VStack gap={3}>
            {stat.options.map((option) => (
              <ProgressBar
                key={option.optionId}
                label={option.label}
                value={option.ratio}
                max={100}
                hasValueLabel
                formatValueLabel={() => formatOptionValue(option.count, option.ratio)}
              />
            ))}
          </VStack>
        )}

        {stat.scale && (
          <VStack gap={3}>
            <MetadataList orientation="horizontal">
              <MetadataListItem label="평균">
                {stat.scale.average === null ? '-' : `${stat.scale.average.toFixed(2)}점`}
              </MetadataListItem>
              <MetadataListItem label="범위">
                {SCALE_MIN}~{SCALE_MAX}점
              </MetadataListItem>
            </MetadataList>
            {stat.scale.distribution.map((bucket) => (
              <ProgressBar
                key={bucket.value}
                label={`${bucket.value}점`}
                value={bucket.count}
                max={scaleBarMax(stat)}
                hasValueLabel
                formatValueLabel={() => `${bucket.count}명`}
                variant="neutral"
              />
            ))}
          </VStack>
        )}

        {stat.type === 'text' && (
          <VStack gap={4}>
            <SummaryPanel
              questionId={stat.questionId}
              textCount={stat.textCount ?? 0}
              llmEnabled={llmEnabled}
              initial={summary}
            />
            <Divider />
            <TextAnswersPanel questionId={stat.questionId} textCount={stat.textCount ?? 0} />
          </VStack>
        )}
      </VStack>
    </Card>
  );
}
