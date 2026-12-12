/**
 * Server-Sent Events 텍스트를 이벤트의 data 값 목록으로 나눈다. 순수.
 * 청크 경계는 임의라(이벤트 중간, 줄 중간에서도 잘림) 끝나지 않은 부분은 다음 push 까지 들고 있는다.
 * 주석 줄(`: ping`)과 data 외의 필드는 무시한다. api 는 이벤트마다 data 한 줄(JSON)을 쓴다 (docs/ASSISTANT_DESIGN.md 5.2).
 */
export type SseParser = { push(chunk: string): string[]; end(): string[] };

function dataOf(block: string): string | null {
  const data = block
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice('data:'.length).replace(/^ /, ''));
  return data.length > 0 ? data.join('\n') : null;
}

export function createSseParser(): SseParser {
  let buffer = '';
  const take = (blocks: string[]) => blocks.flatMap((block) => dataOf(block) ?? []);
  return {
    push(chunk) {
      buffer += chunk.replaceAll('\r\n', '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      return take(blocks);
    },
    end() {
      const rest = buffer;
      buffer = '';
      return take([rest]);
    },
  };
}
