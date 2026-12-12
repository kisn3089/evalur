'use client';

import type { ApiError } from '@survey/shared';
import type { z } from 'zod';
import { readApiError } from './errors';
import { createSseParser } from './sse-parser';

export type EventStreamResult<T> = { ok: true; events: AsyncGenerator<T> } | { ok: false; error: ApiError };

async function* readEvents<S extends z.ZodType>(body: ReadableStream<Uint8Array>, schema: S): AsyncGenerator<z.output<S>> {
  const parser = createSseParser();
  // stream: true — 한글처럼 여러 바이트인 글자가 청크 경계에서 잘려도 다음 청크와 이어 붙여 디코딩한다
  const decoder = new TextDecoder();
  const reader = body.getReader();
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      for (const data of parser.push(decoder.decode(next.value, { stream: true }))) yield schema.parse(JSON.parse(data));
    }
    for (const data of [...parser.push(decoder.decode()), ...parser.end()]) yield schema.parse(JSON.parse(data));
  } finally {
    reader.releaseLock();
  }
}

/**
 * POST 로 SSE 를 받는다 (EventSource 는 GET 만 지원). 브라우저 → /api/* (Next rewrite → api).
 * 스트림을 열기 전의 오류(401·403·400·404·503)는 clientApi 와 같이 결과 객체로 돌려주고,
 * 연 뒤의 오류는 api 가 error 이벤트로 보낸다. 이벤트는 하나씩 schema 로 검증한다.
 * signal 로 중지하면 events 순회가 AbortError 로 끝난다.
 */
export async function postEventStream<S extends z.ZodType>(
  path: string,
  body: unknown,
  schema: S,
  signal: AbortSignal,
): Promise<EventStreamResult<z.output<S>>> {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) return { ok: false, error: await readApiError(res, path) };
  if (!res.body) return { ok: false, error: await readApiError(res, path) };
  return { ok: true, events: readEvents(res.body, schema) };
}
