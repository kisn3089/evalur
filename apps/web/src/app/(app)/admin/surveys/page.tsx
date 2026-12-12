import { adminSurveyPageSchema } from '@survey/shared';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { VStack } from '@astryxdesign/core/VStack';
import { redirect } from 'next/navigation';
import { ListPagination } from '@/components/list-pagination';
import { PageHeader } from '@/components/page-header';
import { AdminSurveyTable } from '@/features/admin-surveys/admin-survey-table';
import { serverApi } from '@/lib/api/server';
import { outOfRangeRedirect, parsePageParam } from '@/lib/pagination';

export const metadata = { title: '설문 관리 · 설문 응답·결과 집계' };

const BASE_PATH = '/admin/surveys';

type Props = { searchParams: Promise<{ page?: string | string[] }> };

/** F-SVY-5: 관리자 설문 목록 (table 템플릿 구성: 헤더 + 툴바 버튼 + 표 + 페이지 번호) */
export default async function AdminSurveysPage({ searchParams }: Props) {
  const page = parsePageParam((await searchParams).page);
  const list = await serverApi(`/admin/surveys?page=${page}`, adminSurveyPageSchema);
  const fallback = outOfRangeRedirect(BASE_PATH, list);
  if (fallback) redirect(fallback);
  return (
    <Layout
      height="auto"
      contentWidth={1080}
      content={
        <LayoutContent padding={6}>
          <VStack gap={6}>
            <HStack gap={3} vAlign="end" hAlign="between" wrap="wrap">
              <PageHeader title="설문 관리" description="설문을 만들고 발행하고 결과를 확인합니다." />
              <Button label="새 설문" variant="primary" href="/admin/surveys/new" />
            </HStack>
            <AdminSurveyTable surveys={list.items} />
            <ListPagination basePath={BASE_PATH} page={list.page} pageSize={list.pageSize} total={list.total} label="설문 목록 페이지" />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
