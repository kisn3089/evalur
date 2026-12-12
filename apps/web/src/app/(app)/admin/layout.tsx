import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireSession } from '@/lib/session';

/** ③ 관리자 영역. 응답자가 주소로 직접 들어오면 응답자 화면으로 보낸다 (API 는 별도로 403). */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireSession();
  if (user.role !== 'admin') redirect('/surveys');
  return children;
}
