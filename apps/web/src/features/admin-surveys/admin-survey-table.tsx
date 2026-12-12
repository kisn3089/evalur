'use client';

import type { AdminSurveyListItem } from '@survey/shared';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { pixel, proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { SurveyStatusToken } from '@/components/survey-status-token';

const columns: TableColumn<AdminSurveyListItem>[] = [
  {
    key: 'title',
    header: '제목',
    width: proportional(1, { minWidth: 220 }),
    renderCell: (s) => <Link href={`/admin/surveys/${s.id}/edit`}>{s.title}</Link>,
  },
  { key: 'status', header: '상태', width: pixel(110), renderCell: (s) => <SurveyStatusToken status={s.status} /> },
  { key: 'questionCount', header: '문항', width: pixel(80), align: 'end', renderCell: (s) => `${s.questionCount}개` },
  {
    key: 'responseCount',
    header: '응답',
    width: pixel(80),
    align: 'end',
    renderCell: (s) => <Badge label={String(s.responseCount)} variant={s.responseCount > 0 ? 'info' : 'neutral'} />,
  },
  {
    key: 'updatedAt',
    header: '수정일',
    width: pixel(200),
    renderCell: (s) => <Timestamp value={s.updatedAt} format="date_time" />,
  },
  {
    key: 'actions',
    header: '',
    width: pixel(250),
    align: 'end',
    renderCell: (s) => (
      <HStack gap={1} hAlign="end">
        <Button label="결과" size="sm" variant="ghost" href={`/admin/surveys/${s.id}/results`} />
        <Button label="미리보기" size="sm" variant="ghost" href={`/surveys/${s.id}`} />
        <Button label="편집" size="sm" variant="ghost" href={`/admin/surveys/${s.id}/edit`} />
      </HStack>
    ),
  },
];

export function AdminSurveyTable({ surveys }: { surveys: AdminSurveyListItem[] }) {
  return (
    <Table
      data={surveys}
      columns={columns}
      idKey="id"
      hasHover
      emptyState={
        <EmptyState
          title="아직 설문이 없습니다"
          description="첫 설문을 만들고 발행하면 응답자에게 보입니다."
          actions={<Button label="첫 설문 만들기" variant="primary" href="/admin/surveys/new" />}
        />
      }
    />
  );
}
