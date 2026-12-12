import { adminSurveyPageSchema, llmSettingsViewSchema, PAGE_SIZE_MAX } from '@survey/shared';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';
import { PageHeader } from '@/components/page-header';
import { AssistantChat } from '@/features/assistant/assistant-chat';
import { AssistantDisabled } from '@/features/assistant/assistant-disabled';
import { contextFromListItem } from '@/features/assistant/assistant-state';
import { serverApi } from '@/lib/api/server';
import { requireSession } from '@/lib/session';

export const metadata = { title: '편집 어시스턴트 · 설문 응답·결과 집계' };

type Props = { searchParams: Promise<{ surveyId?: string | string[] }> };

/** F-AST-1~2 편집 어시스턴트 (ai-chat 템플릿 구성, ASSISTANT_DESIGN 7장) */
export default async function AdminAssistantPage({ searchParams }: Props) {
  // 선택기는 최근 수정된 PAGE_SIZE_MAX 개만 보여 준다 (DECISIONS: 어시스턴트 설문 선택기)
  const [{ surveyId }, user, settings, { items: list }] = await Promise.all([
    searchParams,
    requireSession(),
    serverApi('/admin/settings/llm', llmSettingsViewSchema),
    serverApi(`/admin/surveys?pageSize=${PAGE_SIZE_MAX}`, adminSurveyPageSchema),
  ]);
  const isEnabled = settings.activeOrder.length > 0;
  const requested = Number(typeof surveyId === 'string' ? surveyId : undefined);
  const initial = list.find((item) => item.id === requested);

  return (
    <Layout
      height="auto"
      contentWidth={960}
      content={
        <LayoutContent padding={6}>
          <VStack gap={6}>
            <PageHeader
              title="편집 어시스턴트"
              description="이미 만든 설문을 채팅으로 고칩니다. 새 설문은 만들지 않으며, 제안한 변경안은 [적용]을 눌러야 저장됩니다."
            />
            {isEnabled ? (
              <AssistantChat userId={user.id} surveys={list} initialTarget={initial ? contextFromListItem(initial) : null} />
            ) : (
              <AssistantDisabled />
            )}
          </VStack>
        </LayoutContent>
      }
    />
  );
}
