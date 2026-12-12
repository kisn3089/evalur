import { adminSurveyDetailSchema, idSchema, summaryListSchema, surveyStatsSchema } from '@survey/shared';
import { notFound } from 'next/navigation';
import { ResultsView } from '@/features/results/results-view';
import { serverApi } from '@/lib/api/server';

export const metadata = { title: '결과 · 설문 응답·결과 집계' };

type Props = { params: Promise<{ id: string }> };

/** F-STAT-2·3, F-SUM: 설문 상세·집계(프로시저)·요약을 병렬로 읽는다 */
export default async function SurveyResultsPage({ params }: Props) {
  const parsedId = idSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  const id = parsedId.data;
  const [survey, stats, summaries] = await Promise.all([
    serverApi(`/admin/surveys/${id}`, adminSurveyDetailSchema),
    serverApi(`/admin/surveys/${id}/stats`, surveyStatsSchema),
    serverApi(`/admin/surveys/${id}/summaries`, summaryListSchema),
  ]);
  return <ResultsView survey={survey} stats={stats} summaries={summaries} />;
}
