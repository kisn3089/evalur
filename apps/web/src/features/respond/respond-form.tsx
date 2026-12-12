'use client';

import { type RespondentSurveyDetail, responseSubmitResultSchema } from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { clientApi } from '@/lib/api/client';
import { type FieldErrors, fieldErrorsFromDetails } from '@/lib/form/field-errors';
import { AnswerField } from './answer-field';
import { emptyDraft, initialRespondState, type RespondState, toSubmitBody } from './respond-state';

type Props = { survey: RespondentSurveyDetail; isPreview: boolean };

/** 응답 완료 화면 (이미 응답한 경우에도 같은 화면) */
export function RespondComplete({ title }: { title: string }) {
  return (
    <EmptyState
      title="응답이 제출되었습니다"
      description={`'${title}'에 참여해 주셔서 감사합니다. 응답은 한 번만 제출할 수 있습니다.`}
      actions={<Button label="설문 목록으로" variant="primary" href="/surveys" />}
    />
  );
}

/**
 * F-RSP-2: 응답 작성·제출 (contact-form 구성: 한 열, 문항을 차례로, 맨 아래 제출).
 * 필수 문항 누락은 화면에서 먼저 표시하고, 서버의 INVALID_ANSWER details("answers.<questionId>")도 같은 자리에 표시한다.
 */
export function RespondForm({ survey, isPreview }: Props) {
  const router = useRouter();
  const [state, setState] = useState<RespondState>(() => initialRespondState(survey.questions));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDone, setIsDone] = useState(false);

  if (isDone) return <RespondComplete title={survey.title} />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPreview) return;

    const { body, missing } = toSubmitBody(survey.questions, state);
    if (missing.length > 0) {
      setErrors(Object.fromEntries(missing.map((id) => [`answers.${id}`, '필수 문항입니다.'])));
      setFormError(`필수 문항 ${missing.length}개에 답해 주세요.`);
      return;
    }

    setIsSubmitting(true);
    const result = await clientApi(`/surveys/${survey.id}/responses`, { method: 'POST', body }, responseSubmitResultSchema);
    setIsSubmitting(false);
    if (result.ok) {
      setIsDone(true);
      router.refresh();
      return;
    }
    // 이미 응답했다면(다른 탭 등) 완료 상태로 바꾼다
    if (result.error.code === 'ALREADY_RESPONDED') {
      setIsDone(true);
      router.refresh();
      return;
    }
    setErrors(fieldErrorsFromDetails(result.error.details));
    setFormError(result.error.message);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <VStack gap={6}>
        {isPreview && (
          <Banner
            status="info"
            title="미리보기 – 응답자에게 보이는 화면입니다"
            description="관리자는 응답을 제출할 수 없습니다. 관리자 응답이 집계에 섞이지 않게 하기 위해서입니다."
          />
        )}

        <VStack gap={2}>
          <Heading level={1}>{survey.title}</Heading>
          {survey.description && <Text color="secondary">{survey.description}</Text>}
        </VStack>

        {formError && <Banner status="error" title={formError} />}

        <Card padding={6}>
          <VStack gap={6}>
            {survey.questions.map((question, index) => (
              <VStack key={question.id} gap={6}>
                {index > 0 && <Divider />}
                <AnswerField
                  question={question}
                  index={index}
                  draft={state[question.id] ?? emptyDraft(question)}
                  error={errors[`answers.${question.id}`]}
                  isDisabled={isPreview || isSubmitting}
                  onChange={(draft) => {
                    setState((s) => ({ ...s, [question.id]: draft }));
                    setErrors((e) => ({ ...e, [`answers.${question.id}`]: '' }));
                  }}
                />
              </VStack>
            ))}
          </VStack>
        </Card>

        <VStack hAlign="stretch">
          <Button
            label={isPreview ? '미리보기에서는 제출할 수 없습니다' : '제출하기'}
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            isDisabled={isPreview}
          />
        </VStack>
      </VStack>
    </form>
  );
}
