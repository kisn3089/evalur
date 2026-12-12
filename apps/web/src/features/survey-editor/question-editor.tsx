'use client';

import { isChoiceQuestion, OPTIONS_MAX, OPTIONS_MIN } from '@survey/shared';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import type { Dispatch } from 'react';
import { errorStatus, type FieldErrors } from '@/lib/form/field-errors';
import { type DraftQuestion, type EditorAction, isQuestionType, QUESTION_TYPE_OPTIONS } from './editor-state';

type Props = {
  question: DraftQuestion;
  index: number;
  total: number;
  errors: FieldErrors;
  isLocked: boolean;
  dispatch: Dispatch<EditorAction>;
};

/** 문항 1개 편집 카드. 에러는 서버 details 와 같은 경로(questions.{i}.…)로 찾는다. */
export function QuestionEditor({ question, index, total, errors, isLocked, dispatch }: Props) {
  const path = `questions.${index}`;
  const key = question.key;

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack gap={2} vAlign="center" hAlign="between">
          <Text type="label">문항 {index + 1}</Text>
          <HStack gap={1}>
            <IconButton
              label="위로 이동"
              icon={<Icon icon="arrowUp" />}
              variant="ghost"
              size="sm"
              isDisabled={isLocked || index === 0}
              onClick={() => dispatch({ type: 'question/move', key, direction: -1 })}
            />
            <IconButton
              label="아래로 이동"
              icon={<Icon icon="arrowDown" />}
              variant="ghost"
              size="sm"
              isDisabled={isLocked || index === total - 1}
              onClick={() => dispatch({ type: 'question/move', key, direction: 1 })}
            />
            <IconButton
              label="문항 삭제"
              icon={<Icon icon="close" />}
              variant="ghost"
              size="sm"
              isDisabled={isLocked || total === 1}
              tooltip={total === 1 ? '문항은 1개 이상 있어야 합니다' : undefined}
              onClick={() => dispatch({ type: 'question/remove', key })}
            />
          </HStack>
        </HStack>

        <HStack gap={3} vAlign="end" wrap="wrap">
          <Selector
            label="유형"
            options={QUESTION_TYPE_OPTIONS}
            value={question.type}
            isDisabled={isLocked}
            width={180}
            onChange={(v) => {
              if (isQuestionType(v)) dispatch({ type: 'question/changeType', key, questionType: v });
            }}
          />
          <Switch
            label="필수 응답"
            value={question.required}
            isDisabled={isLocked}
            onChange={(checked) => dispatch({ type: 'question/set', key, patch: { required: checked } })}
          />
        </HStack>

        <TextInput
          label="문항 제목"
          value={question.title}
          isDisabled={isLocked}
          placeholder="예: 교육 전반에 얼마나 만족하셨나요?"
          status={errorStatus(errors[`${path}.title`])}
          onChange={(v) => dispatch({ type: 'question/set', key, patch: { title: v } })}
        />

        {isChoiceQuestion(question.type) ? (
          <VStack gap={2}>
            <Text type="label">보기</Text>
            {question.options.map((option, optionIndex) => (
              <HStack key={option.key} gap={2} vAlign="start">
                <TextInput
                  label={`보기 ${optionIndex + 1}`}
                  isLabelHidden
                  placeholder={`보기 ${optionIndex + 1}`}
                  value={option.label}
                  isDisabled={isLocked}
                  width="100%"
                  status={errorStatus(errors[`${path}.options.${optionIndex}.label`])}
                  onChange={(v) => dispatch({ type: 'option/set', questionKey: key, optionKey: option.key, label: v })}
                />
                <IconButton
                  label={`보기 ${optionIndex + 1} 삭제`}
                  icon={<Icon icon="close" />}
                  variant="ghost"
                  isDisabled={isLocked || question.options.length <= OPTIONS_MIN}
                  onClick={() => dispatch({ type: 'option/remove', questionKey: key, optionKey: option.key })}
                />
              </HStack>
            ))}
            {errors[`${path}.options`] && (
              <FieldStatus type="error" variant="detached" message={errors[`${path}.options`] ?? ''} />
            )}
            <HStack>
              <Button
                label="보기 추가"
                variant="ghost"
                size="sm"
                isDisabled={isLocked || question.options.length >= OPTIONS_MAX}
                onClick={() => dispatch({ type: 'option/add', questionKey: key })}
              />
            </HStack>
          </VStack>
        ) : (
          <Text type="supporting" color="secondary">
            {question.type === 'scale'
              ? '응답자는 1점(매우 불만족)부터 5점(매우 만족) 중 하나를 고릅니다.'
              : '응답자가 자유롭게 글을 씁니다. 결과 화면에서 원문과 요약을 볼 수 있습니다.'}
          </Text>
        )}
      </VStack>
    </Card>
  );
}
