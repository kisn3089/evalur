'use client';

import type { AdminSurveyListItem, AssistantSurveyContext } from '@survey/shared';
import { HStack } from '@astryxdesign/core/HStack';
import { Selector } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';

type Props = {
  surveys: readonly AdminSurveyListItem[];
  target: AssistantSurveyContext | null;
  isDisabled: boolean;
  onSelect: (survey: AdminSurveyListItem) => void;
};

/** 대화의 현재 대상 설문. 메시지에 "id N"을 적으면 서버가 그쪽으로 바꾸고 context 이벤트로 알려 준다. */
export function TargetPicker({ surveys, target, isDisabled, onSelect }: Props) {
  return (
    <HStack gap={3} vAlign="center" wrap="wrap">
      <Selector
        label="대상 설문"
        isLabelHidden
        size="sm"
        hasSearch
        searchPlaceholder="설문 검색"
        placeholder="대상 설문 선택"
        emptyText="설문이 없습니다"
        emptySearchText="일치하는 설문이 없습니다"
        isDisabled={isDisabled}
        options={surveys.map((s) => ({ value: String(s.id), label: `#${s.id} ${s.title}` }))}
        value={target ? String(target.id) : undefined}
        onChange={(value) => {
          const survey = surveys.find((s) => String(s.id) === value);
          if (survey) onSelect(survey);
        }}
      />
      {target ? (
        <HStack gap={2} vAlign="center">
          <Token label={`#${target.id}`} size="sm" />
          <StatusDot
            variant={target.isLocked ? 'warning' : 'success'}
            label={target.isLocked ? '잠김' : '편집 가능'}
          />
          <Text type="supporting" color="secondary">
            {target.isLocked ? `잠김 · 응답 ${target.responseCount}건 (제목·설명만 변경 가능)` : '편집 가능'}
          </Text>
        </HStack>
      ) : (
        <Text type="supporting" color="secondary">
          메시지에 &quot;id 4&quot;처럼 설문 id를 적거나 대상을 고르세요.
        </Text>
      )}
    </HStack>
  );
}
