'use client';

import { type Question, SCALE_MAX, SCALE_MIN, TEXT_ANSWER_MAX_LENGTH } from '@survey/shared';
import { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { HStack } from '@astryxdesign/core/HStack';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { VStack } from '@astryxdesign/core/VStack';
import { errorStatus } from '@/lib/form/field-errors';
import type { AnswerDraft } from './respond-state';

const SCALE_VALUES = Array.from({ length: SCALE_MAX - SCALE_MIN + 1 }, (_, i) => SCALE_MIN + i);

type Props = {
  question: Question;
  index: number;
  draft: AnswerDraft;
  error: string | undefined;
  isDisabled: boolean;
  onChange: (draft: AnswerDraft) => void;
};

/** 문항 유형별 입력 (FRONTEND_DESIGN 5.4 표). 라벨에 번호와 필수/선택 표시를 붙인다. */
export function AnswerField({ question, index, draft, error, isDisabled, onChange }: Props) {
  const label = `${index + 1}. ${question.title}`;
  const requirement = question.required ? { isRequired: true } : { isOptional: true };

  switch (draft.type) {
    case 'single_choice':
      return (
        <RadioList
          label={label}
          {...requirement}
          value={draft.optionId === null ? '' : String(draft.optionId)}
          isDisabled={isDisabled}
          status={errorStatus(error)}
          onChange={(v) => onChange({ type: 'single_choice', optionId: Number(v) })}
        >
          {question.options.map((o) => (
            <RadioListItem key={o.id} value={String(o.id)} label={o.label} />
          ))}
        </RadioList>
      );

    case 'multiple_choice':
      return (
        <CheckboxList
          label={label}
          description="해당하는 것을 모두 골라 주세요."
          {...requirement}
          value={draft.optionIds.map(String)}
          isDisabled={isDisabled}
          status={errorStatus(error)}
          onChange={(values) => onChange({ type: 'multiple_choice', optionIds: values.map(Number) })}
        >
          {question.options.map((o) => (
            <CheckboxListItem key={o.id} value={String(o.id)} label={o.label} />
          ))}
        </CheckboxList>
      );

    case 'text':
      return (
        <TextArea
          label={label}
          {...requirement}
          rows={4}
          maxLength={TEXT_ANSWER_MAX_LENGTH}
          value={draft.text}
          isDisabled={isDisabled}
          status={errorStatus(error)}
          onChange={(v) => onChange({ type: 'text', text: v })}
        />
      );

    case 'scale':
      // SegmentedControl 은 라벨·상태를 그리지 않으므로 Text 라벨과 FieldStatus 를 붙인다
      return (
        <VStack gap={2}>
          <HStack gap={2} vAlign="center">
            <Text type="label">{label}</Text>
            <Text type="supporting" color="secondary">
              {question.required ? '필수' : '선택'}
            </Text>
          </HStack>
          <SegmentedControl
            label={label}
            layout="fill"
            value={draft.value === null ? '' : String(draft.value)}
            isDisabled={isDisabled}
            onChange={(v) => onChange({ type: 'scale', value: Number(v) })}
          >
            {SCALE_VALUES.map((v) => (
              <SegmentedControlItem key={v} value={String(v)} label={`${v}점`} />
            ))}
          </SegmentedControl>
          <HStack hAlign="between">
            <Text type="supporting" color="secondary">
              {SCALE_MIN}점: 매우 불만족
            </Text>
            <Text type="supporting" color="secondary">
              {SCALE_MAX}점: 매우 만족
            </Text>
          </HStack>
          {error && <FieldStatus type="error" variant="detached" message={error} />}
        </VStack>
      );
  }
}
