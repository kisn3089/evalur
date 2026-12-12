import { idSchema, respondentSurveyDetailSchema } from '@survey/shared';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { notFound } from 'next/navigation';
import { RespondComplete, RespondForm } from '@/features/respond/respond-form';
import { serverApi } from '@/lib/api/server';
import { requireSession } from '@/lib/session';

export const metadata = { title: '설문 응답 · 설문 응답·결과 집계' };

type Props = { params: Promise<{ id: string }> };

/** F-RSP-2·3, F-SVY-6 (contact-form 템플릿 구성: 한 열 640) */
export default async function SurveyResponsePage({ params }: Props) {
  const parsedId = idSchema.safeParse((await params).id);
  if (!parsedId.success) notFound();
  const [user, survey] = await Promise.all([
    requireSession(),
    serverApi(`/surveys/${parsedId.data}`, respondentSurveyDetailSchema),
  ]);
  const isPreview = user.role === 'admin';

  return (
    <Layout
      height="auto"
      contentWidth={640}
      content={
        <LayoutContent padding={6}>
          {survey.hasResponded && !isPreview ? (
            <RespondComplete title={survey.title} />
          ) : (
            <RespondForm survey={survey} isPreview={isPreview} />
          )}
        </LayoutContent>
      }
    />
  );
}
