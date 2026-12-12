'use client';

import type { AssistantPlanView } from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { proportional, Table, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type { PlanStatus } from './assistant-state';
import { type ChangeRow, describeChange } from './change-format';

type Row = ChangeRow & { id: number };

const columns: TableColumn<Row>[] = [
  {
    key: 'kind',
    header: '종류',
    width: proportional(1, { minWidth: 96 }),
    renderCell: (row) => <Token label={row.kindLabel} color={row.tone} size="sm" />,
  },
  { key: 'position', header: '위치', width: proportional(1.2, { minWidth: 120 }), renderCell: (row) => row.position },
  { key: 'before', header: '변경 전', width: proportional(1.5, { minWidth: 120 }), renderCell: (row) => row.before },
  { key: 'after', header: '변경 후', width: proportional(1.5, { minWidth: 120 }), renderCell: (row) => row.after },
];

const STATUS_NOTE: Partial<Record<PlanStatus, string>> = {
  applied: '적용했습니다.',
  cancelled: '취소한 변경안입니다.',
  stale: '새 요청을 보내 이 변경안은 더 이상 적용할 수 없습니다.',
};

type Props = {
  plan: AssistantPlanView;
  status: PlanStatus;
  error: string | null;
  /** 구분선 앞(닫힌 구간)의 카드. 상태와 상관없이 [적용]·[취소]를 숨긴다 */
  isReadOnly: boolean;
  onApply: () => void;
  onCancel: () => void;
};

/**
 * 변경안 카드 (ASSISTANT_DESIGN 7.1). 서버가 계산한 changes·warnings 만으로 그린다 —
 * 모델 문장과 실제 계획이 어긋나도 관리자가 보는 것과 저장되는 것이 같도록.
 */
export function PlanCard({ plan, status, error, isReadOnly, onApply, onCancel }: Props) {
  const rows: Row[] = plan.changes.map((change, index) => ({ id: index, ...describeChange(change) }));
  const isActionable = !isReadOnly && (status === 'pending' || status === 'applying');
  const note = STATUS_NOTE[status];

  return (
    <Card padding={4} elevation="low">
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Text weight="semibold">변경안 · 설문 #{plan.surveyId}</Text>
          <Text type="supporting" color="secondary">
            기준: <Timestamp value={plan.baseUpdatedAt} format="date_time" /> 수정본
          </Text>
        </HStack>
        <Table data={rows} columns={columns} idKey="id" />
        {plan.warnings.map((warning) => (
          <Banner key={warning} status="warning" title={warning} />
        ))}
        {error && <Banner status="error" title={error} />}
        <Text type="supporting" color="secondary">
          아래 변경만 적용됩니다. 문항·보기 번호는 변경 전 기준입니다.
        </Text>
        <HStack gap={2} hAlign="end" wrap="wrap">
          {note && (
            <Text type="supporting" color="secondary">
              {note}
            </Text>
          )}
          <Button label="편집 화면에서 보기" variant="ghost" size="sm" href={`/admin/surveys/${plan.surveyId}/edit`} />
          {isActionable && (
            <>
              <Button label="취소" variant="secondary" size="sm" onClick={onCancel} isDisabled={status === 'applying'} />
              <Button label="적용" variant="primary" size="sm" onClick={onApply} isLoading={status === 'applying'} />
            </>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}
