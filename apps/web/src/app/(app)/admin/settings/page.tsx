import { llmSettingsViewSchema } from '@survey/shared';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';
import { PageHeader } from '@/components/page-header';
import { LlmSettingsForm } from '@/features/settings/llm-settings-form';
import { serverApi } from '@/lib/api/server';

export const metadata = { title: '설정 · 설문 응답·결과 집계' };

/** F-SUM-3 (settings 템플릿 구성: 한 열로 이어지는 설정 폼) */
export default async function AdminSettingsPage() {
  const view = await serverApi('/admin/settings/llm', llmSettingsViewSchema);
  return (
    <Layout
      height="auto"
      contentWidth={720}
      content={
        <LayoutContent padding={6}>
          <VStack gap={6}>
            <PageHeader title="설정" description="주관식 요약에 사용할 LLM Provider의 우선순위를 정합니다." />
            <LlmSettingsForm initial={view} />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
