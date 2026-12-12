import 'server-only';
import { type SessionUser, sessionUserSchema } from '@survey/shared';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { serverApiOrNull } from './api/server';

/** 한 요청 안에서 /auth/me 를 한 번만 호출한다. 비로그인이면 null. */
export const getSession = cache((): Promise<SessionUser | null> => serverApiOrNull('/auth/me', sessionUserSchema));

/** 로그인 필수 화면. 세션이 없거나 만료되면 /login 으로. */
export async function requireSession(): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect('/login');
  return user;
}
