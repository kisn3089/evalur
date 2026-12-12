'use client';

import {
  type AdminSurveyDetail,
  adminSurveyDetailSchema,
  type ApiError,
  type QuestionType,
  type SurveyStatus,
  surveyCreateSchema,
  surveyMetaUpdateSchema,
  surveyStructureSchema,
} from '@survey/shared';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutHeader, LayoutPanel } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useRouter } from 'next/navigation';
import { useEffect, useReducer, useState } from 'react';
import { SurveyStatusToken } from '@/components/survey-status-token';
import { clientApi } from '@/lib/api/client';
import { errorStatus, type FieldErrors, fieldErrorsFromDetails, fieldErrorsFromIssues } from '@/lib/form/field-errors';
import {
  createInitialState,
  editorReducer,
  isDirty,
  isQuestionType,
  QUESTION_TYPE_OPTIONS,
  stateFromDetail,
  toCreateRequest,
  toStructureRequest,
} from './editor-state';
import { QuestionEditor } from './question-editor';

type Props = { mode: 'create' } | { mode: 'edit'; initial: AdminSurveyDetail };

/** 현재 상태에서 누를 수 있는 상태 전환 버튼 (서버의 SPEC 3.2 전이표와 같은 규칙) */
function statusActions(detail: AdminSurveyDetail): { label: string; to: SurveyStatus; variant: 'primary' | 'secondary' }[] {
  switch (detail.status) {
    case 'draft':
      return [{ label: '발행하기', to: 'published', variant: 'primary' }];
    case 'published':
      return [
        { label: '마감하기', to: 'closed', variant: 'secondary' },
        ...(detail.responseCount === 0 ? [{ label: '작성 중으로 되돌리기', to: 'draft' as const, variant: 'secondary' as const }] : []),
      ];
    case 'closed':
      return [{ label: '다시 열기', to: 'published', variant: 'primary' }];
  }
}

/**
 * 설문 생성·수정 편집기 (form-two-column 구성: 왼쪽 입력, 오른쪽 고정 맥락 패널).
 * 수정 모드는 메타(PATCH)와 구조(PUT)를 바뀐 쪽만 저장한다. 응답이 있으면 구조는 읽기 전용.
 */
export function SurveyEditor(props: Props) {
  const router = useRouter();
  const showToast = useToast();
  const [detail, setDetail] = useState<AdminSurveyDetail | null>(props.mode === 'edit' ? props.initial : null);
  const [state, dispatch] = useReducer(editorReducer, props, (p) =>
    p.mode === 'edit' ? stateFromDetail(p.initial) : createInitialState(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pendingStatus, setPendingStatus] = useState<SurveyStatus | null>(null);
  const [addType, setAddType] = useState<QuestionType>('single_choice');

  const isLocked = detail?.isLocked ?? false;
  const dirty = isDirty(state);

  // 저장하지 않은 변경이 있으면 페이지를 떠나기 전에 경고
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  const applySaved = (saved: AdminSurveyDetail) => {
    setDetail(saved);
    dispatch({ type: 'saved', state: stateFromDetail(saved) });
    setErrors({});
    setFormError(null);
  };

  const showApiError = (error: ApiError) => {
    setErrors(fieldErrorsFromDetails(error.details));
    setFormError(error.message);
    if (error.code === 'SURVEY_LOCKED') router.refresh();
  };

  async function create() {
    const parsed = surveyCreateSchema.safeParse(toCreateRequest(state));
    if (!parsed.success) {
      setErrors(fieldErrorsFromIssues(parsed.error.issues));
      setFormError('입력한 내용을 확인해 주세요.');
      return;
    }
    setIsSaving(true);
    const result = await clientApi('/admin/surveys', { method: 'POST', body: parsed.data }, adminSurveyDetailSchema);
    setIsSaving(false);
    if (!result.ok) return showApiError(result.error);
    if (!result.data) return;
    // 이동 전에 dirty 를 내려 beforeunload 경고가 뜨지 않게 한다
    applySaved(result.data);
    showToast({ body: '설문을 만들었습니다. 발행하면 응답자에게 보입니다.' });
    router.replace(`/admin/surveys/${result.data.id}/edit`);
  }

  async function save(current: AdminSurveyDetail) {
    const metaParsed = state.dirty.meta ? surveyMetaUpdateSchema.safeParse(state.meta) : null;
    const structureParsed =
      state.dirty.structure && !current.isLocked ? surveyStructureSchema.safeParse(toStructureRequest(state)) : null;
    const issues = [...(metaParsed?.error?.issues ?? []), ...(structureParsed?.error?.issues ?? [])];
    if (issues.length > 0) {
      setErrors(fieldErrorsFromIssues(issues));
      setFormError('입력한 내용을 확인해 주세요.');
      return;
    }

    setIsSaving(true);
    let latest = current;
    if (metaParsed?.data) {
      const result = await clientApi(`/admin/surveys/${current.id}`, { method: 'PATCH', body: metaParsed.data }, adminSurveyDetailSchema);
      if (!result.ok) {
        setIsSaving(false);
        return showApiError(result.error);
      }
      if (result.data) latest = result.data;
    }
    if (structureParsed?.data) {
      const result = await clientApi(
        `/admin/surveys/${current.id}/questions`,
        { method: 'PUT', body: structureParsed.data },
        adminSurveyDetailSchema,
      );
      if (!result.ok) {
        setIsSaving(false);
        if (metaParsed) setDetail(latest);
        showApiError(result.error);
        if (metaParsed) showToast({ body: '제목·설명은 저장했지만 문항은 저장하지 못했습니다.', type: 'error' });
        return;
      }
      if (result.data) latest = result.data;
    }
    setIsSaving(false);
    applySaved(latest);
    showToast({ body: '저장했습니다.' });
    router.refresh();
  }

  async function changeStatus(current: AdminSurveyDetail, to: SurveyStatus) {
    setPendingStatus(to);
    const result = await clientApi(`/admin/surveys/${current.id}`, { method: 'PATCH', body: { status: to } }, adminSurveyDetailSchema);
    setPendingStatus(null);
    if (!result.ok) return showApiError(result.error);
    if (!result.data) return;
    // 상태만 반영하고 편집 중인 내용은 유지한다
    setDetail(result.data);
    showToast({ body: `상태를 '${to === 'published' ? '진행 중' : to === 'closed' ? '마감' : '작성 중'}'으로 바꿨습니다.` });
    router.refresh();
  }

  const header = (
    <LayoutHeader hasDivider>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <VStack gap={1}>
          <Heading level={1}>{props.mode === 'create' ? '새 설문' : '설문 수정'}</Heading>
          <Text type="supporting" color="secondary">
            문항은 위에서부터 순서대로 응답자에게 보입니다.
          </Text>
        </VStack>
        <Button label="목록으로" variant="ghost" href="/admin/surveys" />
      </HStack>
    </LayoutHeader>
  );

  const content = (
    <LayoutContent padding={6}>
      <VStack gap={6}>
        {formError && <Banner status="error" title={formError} />}
        {isLocked && (
          <Banner
            status="info"
            title={`응답이 ${detail?.responseCount ?? 0}건 있어 문항 구조를 수정할 수 없습니다.`}
            description="제목·설명·상태만 바꿀 수 있습니다. 보기를 바꾸면 기존 응답의 의미가 달라지기 때문입니다."
          />
        )}

        <VStack gap={4}>
          <TextInput
            label="설문 제목"
            value={state.meta.title}
            placeholder="예: 2026 하반기 사내 교육 만족도 조사"
            status={errorStatus(errors.title)}
            onChange={(v) => dispatch({ type: 'meta/set', field: 'title', value: v })}
          />
          <TextArea
            label="설명"
            isOptional
            rows={3}
            value={state.meta.description}
            status={errorStatus(errors.description)}
            onChange={(v) => dispatch({ type: 'meta/set', field: 'description', value: v })}
          />
        </VStack>

        <Divider />

        <VStack gap={4}>
          {errors.questions && <Banner status="error" title={errors.questions} />}
          {state.questions.map((question, index) => (
            <QuestionEditor
              key={question.key}
              question={question}
              index={index}
              total={state.questions.length}
              errors={errors}
              isLocked={isLocked}
              dispatch={dispatch}
            />
          ))}
          {!isLocked && (
            <HStack gap={2} vAlign="end">
              <Selector
                label="추가할 문항 유형"
                options={QUESTION_TYPE_OPTIONS}
                value={addType}
                width={180}
                onChange={(v) => {
                  if (isQuestionType(v)) setAddType(v);
                }}
              />
              <Button
                label="문항 추가"
                onClick={() => dispatch({ type: 'question/add', questionType: addType })}
              />
            </HStack>
          )}
        </VStack>
      </VStack>
    </LayoutContent>
  );

  const panel = (
    <LayoutPanel width={320} hasDivider label="설문 상태와 저장">
      <VStack gap={5}>
        {detail ? (
          <>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center">
                <Text type="label">상태</Text>
                <SurveyStatusToken status={detail.status} size="md" />
              </HStack>
              <VStack gap={2} hAlign="stretch">
                {statusActions(detail).map((action) => (
                  <Button
                    key={action.to}
                    label={action.label}
                    variant={action.variant}
                    isLoading={pendingStatus === action.to}
                    isDisabled={pendingStatus !== null && pendingStatus !== action.to}
                    onClick={() => changeStatus(detail, action.to)}
                  />
                ))}
              </VStack>
            </VStack>
            <MetadataList>
              <MetadataListItem label="문항 수">{detail.questions.length}개</MetadataListItem>
              <MetadataListItem label="응답 수">{detail.responseCount}건</MetadataListItem>
              <MetadataListItem label="수정일">
                <Timestamp value={detail.updatedAt} format="date_time" />
              </MetadataListItem>
            </MetadataList>
            <Button label="결과 보기" variant="secondary" href={`/admin/surveys/${detail.id}/results`} />
            <Button label="어시스턴트로 수정" variant="ghost" href={`/admin/assistant?surveyId=${detail.id}`} />
          </>
        ) : (
          <Text color="secondary">저장하면 작성 중 상태로 만들어집니다. 발행해야 응답자에게 보입니다.</Text>
        )}

        <Divider />

        <VStack gap={2} hAlign="stretch">
          {dirty && (
            <Text type="supporting" color="secondary">
              저장하지 않은 변경이 있습니다.
            </Text>
          )}
          <Button
            label={props.mode === 'create' ? '만들기' : '저장'}
            variant="primary"
            isLoading={isSaving}
            isDisabled={props.mode === 'edit' && !dirty}
            onClick={() => (detail && props.mode === 'edit' ? save(detail) : create())}
          />
        </VStack>
      </VStack>
    </LayoutPanel>
  );

  return <Layout height="fill" header={header} content={content} end={panel} />;
}
