import { adminSurveyDetailSchema, idSchema } from '@survey/shared';
import { notFound } from 'next/navigation';
import { SurveyEditor } from '@/features/survey-editor/survey-editor';
import { serverApi } from '@/lib/api/server';

export const metadata = { title: '설문 수정 · 설문 응답·결과 집계' };

type Props = { params: Promise<{ id: string }> };

/** F-SVY-2~4. key 로 설문 id·수정일을 줘서, 저장 후 refresh 로 새 데이터가 오면 편집기를 새로 맞춘다 */
export default async function EditSurveyPage({ params }: Props) {
  const parsedId = idSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  const survey = await serverApi(`/admin/surveys/${parsedId.data}`, adminSurveyDetailSchema);
  return <SurveyEditor key={survey.id} mode="edit" initial={survey} />;
}
