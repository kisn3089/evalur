'use client';

import type { AdminSurveyDetail, SummaryList, SurveyStats } from '@survey/shared';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';
import { SURVEY_STATUS_LABELS, SurveyStatusToken } from '@/components/survey-status-token';
import { headlineAverage } from './format';
import { QuestionStatCard } from './question-stat-card';

function MetricTile({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <Card>
      <VStack gap={1}>
        <Heading level={4} accessibilityLevel={3}>
          {label}
        </Heading>
        <Heading level={2} accessibilityLevel={4}>
          {value}
        </Heading>
        {note && (
          <Text type="supporting" color="secondary">
            {note}
          </Text>
        )}
      </VStack>
    </Card>
  );
}

type Props = { survey: AdminSurveyDetail; stats: SurveyStats; summaries: SummaryList };

/** F-STAT-2 (dashboard 템플릿 구성: 헤더 → 지표 타일 → 문항별 카드) */
export function ResultsView({ survey, stats, summaries }: Props) {
  const average = headlineAverage(stats);
  const summaryByQuestion = new Map(summaries.items.map((s) => [s.questionId, s]));

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={6}>
          <VStack gap={6}>
            <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <Heading level={1}>{survey.title}</Heading>
                  <SurveyStatusToken status={survey.status} size="md" />
                </HStack>
                <Text type="supporting" color="secondary">
                  문항별 결과는 저장 프로시저(sp_survey_stats)로 집계합니다.
                </Text>
              </VStack>
              <HStack gap={2}>
                <Button label="설문 수정" variant="secondary" href={`/admin/surveys/${survey.id}/edit`} />
                <Button label="목록으로" variant="ghost" href="/admin/surveys" />
              </HStack>
            </HStack>

            <Grid columns={{ minWidth: 200, max: 4, repeat: 'fit' }} gap={4}>
              <MetricTile label="총 응답" value={`${stats.totalResponses}건`} />
              <MetricTile label="문항" value={`${stats.questions.length}개`} />
              <MetricTile label="상태" value={SURVEY_STATUS_LABELS[survey.status]} />
              <MetricTile
                label="척도 평균"
                value={average === null ? '-' : `${average.toFixed(2)}점`}
                note={average === null ? '척도 문항의 응답이 없습니다' : '모든 척도 문항 응답의 평균 (1~5점)'}
              />
            </Grid>

            {stats.totalResponses === 0 && (
              <EmptyState
                title="아직 응답이 없습니다"
                description={survey.status === 'published' ? '응답이 들어오면 문항별 결과가 채워집니다.' : '설문을 발행하면 응답자가 응답할 수 있습니다.'}
              />
            )}

            <Grid columns={{ minWidth: 360, max: 2, repeat: 'fit' }} gap={4}>
              {stats.questions.map((stat) => (
                <QuestionStatCard
                  key={stat.questionId}
                  stat={stat}
                  totalResponses={stats.totalResponses}
                  llmEnabled={summaries.llmEnabled}
                  summary={summaryByQuestion.get(stat.questionId) ?? null}
                />
              ))}
            </Grid>
          </VStack>
        </LayoutContent>
      }
    />
  );
}
