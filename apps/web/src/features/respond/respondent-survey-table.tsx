'use client';

import type { RespondentSurveyListItem } from '@survey/shared';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Table, type TableColumn, pixel, proportional } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';

const columns: TableColumn<RespondentSurveyListItem>[] = [
  {
    key: 'title',
    header: '설문',
    width: proportional(1, { minWidth: 240 }),
    renderCell: (s) => (
      <VStack gap={0.5}>
        <Text type="label">{s.title}</Text>
        {s.description && (
          <Text type="supporting" color="secondary" maxLines={1}>
            {s.description}
          </Text>
        )}
      </VStack>
    ),
  },
  { key: 'questionCount', header: '문항', width: pixel(80), align: 'end', renderCell: (s) => `${s.questionCount}개` },
  {
    key: 'hasResponded',
    header: '상태',
    width: pixel(110),
    renderCell: (s) =>
      s.hasResponded ? <Token label="응답 완료" color="gray" size="sm" /> : <Token label="참여 가능" color="green" size="sm" />,
  },
  {
    key: 'action',
    header: '',
    width: pixel(120),
    align: 'end',
    renderCell: (s) => (
      <Button
        label={s.hasResponded ? '응답 완료' : '응답하기'}
        size="sm"
        variant={s.hasResponded ? 'ghost' : 'primary'}
        isDisabled={s.hasResponded}
        href={s.hasResponded ? undefined : `/surveys/${s.id}`}
      />
    ),
  },
];

/** F-RSP-1: 진행 중 설문 목록 */
export function RespondentSurveyTable({ surveys }: { surveys: RespondentSurveyListItem[] }) {
  return (
    <Table
      data={surveys}
      columns={columns}
      idKey="id"
      emptyState={<EmptyState title="참여할 수 있는 설문이 없습니다" description="새 설문이 열리면 여기에 표시됩니다." />}
    />
  );
}
