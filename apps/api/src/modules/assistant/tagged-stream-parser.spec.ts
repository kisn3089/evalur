import { describe, expect, it } from 'vitest';
import { type ParserEvent, TaggedStreamParser } from './tagged-stream-parser.js';

/** 청크 나누기와 무관하게 같은 의미가 되는지 보려고 reply-delta 는 합친다 */
function run(chunks: readonly string[]) {
  const parser = new TaggedStreamParser();
  const events: ParserEvent[] = [...chunks.flatMap((c) => parser.push(c)), ...parser.end()];
  return {
    events,
    plan: events.flatMap((e) => (e.type === 'plan' ? [e.raw] : [])),
    reply: events.flatMap((e) => (e.type === 'reply-delta' ? [e.text] : [])).join(''),
    replyEnded: events.some((e) => e.type === 'reply-end'),
    errors: events.flatMap((e) => (e.type === 'format-error' ? [e.code] : [])),
  };
}

const OUTPUT = '<plan>{"intent":"clarify"}</plan>\n<reply>\n몇 번 문항인가요?\n</reply>';

describe('TaggedStreamParser', () => {
  it('한 덩어리 출력을 plan 과 reply 로 나눈다', () => {
    expect(run([OUTPUT])).toMatchObject({
      plan: ['{"intent":"clarify"}'],
      reply: '몇 번 문항인가요?',
      replyEnded: true,
      errors: [],
    });
  });

  it('한 글자씩 들어와도(태그가 청크 경계에서 잘려도) 결과가 같다', () => {
    const result = run([...OUTPUT]);
    expect(result.plan).toEqual(['{"intent":"clarify"}']);
    expect(result.reply).toBe('몇 번 문항인가요?');
    expect(result.errors).toEqual([]);
  });

  it('plan 이 닫히기 전에는 reply-delta 를 내지 않는다', () => {
    const parser = new TaggedStreamParser();
    expect(parser.push('<plan>{"intent":"info"')).toEqual([]);
    expect(parser.push('}</plan><reply>보기는')).toEqual([
      { type: 'plan', raw: '{"intent":"info"}' },
      { type: 'reply-delta', text: '보기는' },
    ]);
  });

  it('reply 안의 단어 사이 공백은 유지하고, 닫는 태그 일부는 다음 청크까지 들고 있는다', () => {
    const parser = new TaggedStreamParser();
    parser.push('<plan>{}</plan><reply>3번 ');
    expect(parser.push('보기를 </re')).toEqual([{ type: 'reply-delta', text: ' 보기를' }]);
    expect(parser.push('ply> 뒤 군더더기')).toEqual([{ type: 'reply-end' }]);
  });

  it('plan 앞 공백은 허용하고, plan 이 아닌 텍스트로 시작하면 FORMAT_NO_PLAN', () => {
    expect(run(['  \n', OUTPUT]).errors).toEqual([]);
    expect(run(['네, 알겠습니다. ', OUTPUT]).errors).toEqual(['FORMAT_NO_PLAN']);
    expect(run(['```xml\n', OUTPUT]).errors).toEqual(['FORMAT_NO_PLAN']);
  });

  it('출력이 비거나 plan 이 닫히지 않으면 형식 오류', () => {
    expect(run([]).errors).toEqual(['FORMAT_NO_PLAN']);
    expect(run(['<pla']).errors).toEqual(['FORMAT_NO_PLAN']);
    expect(run(['<plan>{"intent":']).errors).toEqual(['FORMAT_UNCLOSED_PLAN']);
    expect(run(['<plan>', 'x'.repeat(10_001)]).errors).toEqual(['FORMAT_PLAN_TOO_LONG']);
  });

  it('reply 가 없으면 plan 만 내고, 닫는 태그 없이 끝나면 남은 텍스트를 내보낸다', () => {
    expect(run(['<plan>{}</plan>'])).toMatchObject({ plan: ['{}'], reply: '', replyEnded: false });
    expect(run(['<plan>{}</plan>설명만 있음'])).toMatchObject({ reply: '', replyEnded: false });
    expect(run(['<plan>{}</plan><reply>잘린 설명', ' 끝 '])).toMatchObject({ reply: '잘린 설명 끝', replyEnded: true });
  });
});
