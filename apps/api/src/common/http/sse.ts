import type { Response } from 'express';
import type { z } from 'zod';
import { SSE_HEARTBEAT_MS } from '../../config/constants.js';

export type SseStream<T> = {
  /** 클라이언트가 연결을 끊으면 abort 된다. LLM 호출에 넘겨 Provider 스트림까지 끊는다. */
  signal: AbortSignal;
  send(event: T): void;
  close(): void;
};

/**
 * Server-Sent Events 응답을 연다 (docs/ASSISTANT_DESIGN.md 5.2).
 * 이벤트마다 schema.parse 를 거친 JSON 한 줄(`data: …`)을 쓴다 — Controller 의 "반환 직전 parse" 규칙을 이벤트 단위로 적용.
 * 헤더를 보낸 뒤에는 HTTP 상태로 오류를 알릴 수 없으므로, 호출한 쪽이 오류도 이벤트로 보내야 한다.
 */
export function openSse<S extends z.ZodType>(res: Response, schema: S): SseStream<z.input<S>> {
  const controller = new AbortController();
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  // no-transform: 중간의 gzip 압축(Next 서버 등)이 이벤트를 모아 두지 않게 한다
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const heartbeat = setInterval(() => res.write(': ping\n\n'), SSE_HEARTBEAT_MS);
  // req 의 'close' 는 요청 본문을 다 읽은 직후(Node 16+)에 발생하므로 연결 종료는 응답의 'close' 로 감지한다
  res.on('close', () => {
    clearInterval(heartbeat);
    if (!res.writableEnded) controller.abort(new Error('client disconnected'));
  });

  return {
    signal: controller.signal,
    send(event) {
      if (res.writableEnded || controller.signal.aborted) return;
      res.write(`data: ${JSON.stringify(schema.parse(event))}\n\n`);
    },
    close() {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    },
  };
}
