import { redirect } from 'next/navigation';
import { homePathFor, safeNextPath } from '@/lib/auth/paths';
import { getSession } from '@/lib/session';
import { LoginForm } from './login-form';

export const metadata = { title: '로그인 · 설문 응답·결과 집계' };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

/**
 * 세션이 유효할 때만 역할별 화면으로 보낸다(만료된 쿠키는 그대로 로그인 폼).
 * proxy 가 쿠키 유무로 /login 을 판단하지 않는 이유는 docs/FRONTEND_DESIGN.md 2장 참고.
 */
export default async function LoginPage({ searchParams }: Props) {
  const { next } = await searchParams;
  const nextPath = safeNextPath(typeof next === 'string' ? next : null);
  const user = await getSession();
  if (user) redirect(nextPath ?? homePathFor(user.role));

  return <LoginForm nextPath={nextPath} showTestAccounts={process.env.NODE_ENV !== 'production' || process.env.SHOW_TEST_ACCOUNTS === 'true'} />;
}
