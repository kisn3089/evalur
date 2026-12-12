import { respondentSurveyPageSchema } from '@survey/shared';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';
import { redirect } from 'next/navigation';
import { ListPagination } from '@/components/list-pagination';
import { PageHeader } from '@/components/page-header';
import { RespondentSurveyTable } from '@/features/respond/respondent-survey-table';
import { serverApi } from '@/lib/api/server';
import { outOfRangeRedirect, parsePageParam } from '@/lib/pagination';

export const metadata = { title: '설문 참여 · 설문 응답·결과 집계' };

const BASE_PATH = '/surveys';

type Props = { searchParams: Promise<{ page?: string | string[] }> };

/** F-RSP-1 (table 템플릿 구성 + 페이지 번호) */
export default async function SurveysPage({ searchParams }: Props) {
  const page = parsePageParam((await searchParams).page);
  const list = await serverApi(`/surveys?page=${page}`, respondentSurveyPageSchema);
  const fallback = outOfRangeRedirect(BASE_PATH, list);
  if (fallback) redirect(fallback);
  return (
    <Layout
      height="auto"
      contentWidth={960}
      content={
        <LayoutContent padding={6}>
          <VStack gap={6}>
            <PageHeader title="설문 참여" description="진행 중인 설문에 한 번씩 응답할 수 있습니다." />
            <RespondentSurveyTable surveys={list.items} />
            <ListPagination basePath={BASE_PATH} page={list.page} pageSize={list.pageSize} total={list.total} label="설문 목록 페이지" />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
