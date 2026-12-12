import 'server-only';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { z } from 'zod';
import { ApiRequestError, readApiError } from './errors';

const apiBase = () => process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** 서버 컴포넌트 → api 직접 호출. 브라우저 쿠키를 그대로 전달하고 캐시하지 않는다. */
async function request(path: string): Promise<Response> {
  const cookieHeader = (await cookies()).toString();
  return fetch(`${apiBase()}${path}`, { headers: { cookie: cookieHeader }, cache: 'no-store' });
}

/**
 * 읽기 전용 조회. 응답은 shared 스키마로 parse 한다(계약이 깨지면 error.tsx 로).
 * 401 → /login, 403 → /, 404 → not-found.tsx
 */
export async function serverApi<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S>> {
  const res = await request(path);
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status === 404) notFound();
  if (!res.ok) throw new ApiRequestError(await readApiError(res, path));
  return schema.parse(await res.json());
}

/** 401 을 리다이렉트하지 않고 null 로 돌려준다. 로그인 화면처럼 비로그인도 정상인 곳에서 쓴다. */
export async function serverApiOrNull<S extends z.ZodType>(path: string, schema: S): Promise<z.output<S> | null> {
  const res = await request(path);
  if (res.status === 401) return null;
  if (!res.ok) throw new ApiRequestError(await readApiError(res, path));
  return schema.parse(await res.json());
}
