import { redirect } from 'next/navigation';
import { homePathFor } from '@/lib/auth/paths';
import { requireSession } from '@/lib/session';

/** 역할별 기본 화면으로 보낸다 (admin → /admin/surveys, respondent → /surveys). */
export default async function HomePage() {
  const user = await requireSession();
  redirect(homePathFor(user.role));
}
