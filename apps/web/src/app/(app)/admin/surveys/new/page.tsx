import { SurveyEditor } from '@/features/survey-editor/survey-editor';

export const metadata = { title: '새 설문 · 설문 응답·결과 집계' };

/** F-SVY-1·2 */
export default function NewSurveyPage() {
  return <SurveyEditor mode="create" />;
}
