import { describe, expect, it } from 'vitest';
import { createSseParser } from './sse-parser';

const STREAM = 'data: {"type":"context"}\n\n: ping\n\ndata: {"type":"text-delta","delta":"삭제"}\n\ndata: {"type":"done"}\n\n';

function run(chunks: readonly string[]) {
  const parser = createSseParser();
  return [...chunks.flatMap((c) => parser.push(c)), ...parser.end()];
}

describe('createSseParser', () => {
  it('이벤트마다 data 값을 돌려주고 주석(ping)은 무시한다', () => {
    expect(run([STREAM])).toEqual(['{"type":"context"}', '{"type":"text-delta","delta":"삭제"}', '{"type":"done"}']);
  });

  it('한 글자씩 들어와도(이벤트·줄 중간에서 잘려도) 결과가 같다', () => {
    expect(run([...STREAM])).toEqual(run([STREAM]));
  });

  it('끝나지 않은 이벤트는 다음 청크까지 들고 있는다', () => {
    const parser = createSseParser();
    expect(parser.push('data: {"a"')).toEqual([]);
    expect(parser.push(':1}\n')).toEqual([]);
    expect(parser.push('\ndata: x')).toEqual(['{"a":1}']);
    expect(parser.end()).toEqual(['x']);
  });

  it('CRLF 줄바꿈, 여러 줄 data, data 외 필드를 처리한다', () => {
    expect(run(['event: message\r\nid: 1\r\ndata: 첫 줄\r\ndata: 둘째 줄\r\n\r\n'])).toEqual(['첫 줄\n둘째 줄']);
  });
});
