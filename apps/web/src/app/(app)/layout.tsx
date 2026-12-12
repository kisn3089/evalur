import type { ReactNode } from 'react';
import { AppFrame } from '@/components/app-frame';
import { requireSession } from '@/lib/session';

/** ② 로그인 필수 영역. 세션이 없거나 만료되면 /login, 성공하면 역할별 메뉴의 셸을 그린다. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireSession();
  return <AppFrame user={user}>{children}</AppFrame>;
}
