'use client';

import type { ApiError } from '@survey/shared';
import type { z } from 'zod';
import { readApiError } from './errors';

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * 브라우저 → /api/* (Next rewrite → api). 같은 출처라 세션 쿠키가 자동으로 붙는다.
 * 예외를 던지지 않고 결과 객체를 돌려준다 → 폼이 error.code / error.details 로 처리를 고른다.
 */
export async function clientApi<S extends z.ZodType>(
  path: string,
  init: { method: Method; body?: unknown },
  schema?: S,
): Promise<ApiResult<z.output<S> | undefined>> {
  const url = `/api${path}`;
  const res = await fetch(url, {
    method: init.method,
    headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: 'same-origin',
  });
  if (!res.ok) return { ok: false, error: await readApiError(res, path) };
  if (!schema || res.status === 204) return { ok: true, data: undefined };
  return { ok: true, data: schema.parse(await res.json()) };
}
