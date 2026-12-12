/**
 * 모델 출력 `<plan>JSON</plan><reply>설명</reply>` 를 청크 단위로 읽는 파서 (docs/ASSISTANT_PROMPT.md 4.1, 6.1). 순수.
 * plan 이 먼저 닫혀야 reply 를 내보내므로, 호출한 쪽은 'plan' 이벤트에서 검증을 끝낸 뒤에만 reply-delta 를 사용자에게 흘린다.
 * 태그가 청크 경계에서 잘려도(예: "</re" + "ply>") 같은 결과가 나와야 한다.
 */
export type FormatErrorCode = 'FORMAT_NO_PLAN' | 'FORMAT_UNCLOSED_PLAN' | 'FORMAT_PLAN_TOO_LONG';

export type ParserEvent =
  | { type: 'plan'; raw: string }
  | { type: 'reply-delta'; text: string }
  | { type: 'reply-end' }
  | { type: 'format-error'; code: FormatErrorCode };

const PLAN_OPEN = '<plan>';
const PLAN_CLOSE = '</plan>';
const REPLY_OPEN = '<reply>';
const REPLY_CLOSE = '</reply>';
/** plan JSON 은 동작 10개여도 수 KB 이하. 닫히지 않고 계속 커지면 형식 오류로 끊는다 */
const PLAN_MAX_CHARS = 10_000;

type State = 'before-plan' | 'in-plan' | 'before-reply' | 'in-reply' | 'after-reply' | 'failed';

/** text 끝부분 중 tag 의 앞부분과 같은 가장 긴 길이 (다음 청크에서 태그가 완성될 수 있는 부분) */
function partialTagSuffix(text: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, text.length); k > 0; k -= 1) {
    if (text.endsWith(tag.slice(0, k))) return k;
  }
  return 0;
}

export class TaggedStreamParser {
  private state: State = 'before-plan';
  private buffer = '';
  private hasReplyText = false;

  push(chunk: string): ParserEvent[] {
    this.buffer += chunk;
    const events: ParserEvent[] = [];
    // 상태가 바뀌면 남은 버퍼를 다음 상태로 다시 처리한다
    for (let previous: State | null = null; previous !== this.state; ) {
      previous = this.state;
      this.step(events);
    }
    return events;
  }

  end(): ParserEvent[] {
    const events: ParserEvent[] = [];
    switch (this.state) {
      case 'before-plan':
        events.push({ type: 'format-error', code: 'FORMAT_NO_PLAN' });
        break;
      case 'in-plan':
        events.push({ type: 'format-error', code: 'FORMAT_UNCLOSED_PLAN' });
        break;
      case 'in-reply': {
        // 닫는 태그 없이 끝남(최대 토큰 등): 남은 텍스트를 내보내고 닫는다
        const rest = this.hasReplyText ? this.buffer.trimEnd() : this.buffer.trim();
        if (rest) events.push({ type: 'reply-delta', text: rest });
        events.push({ type: 'reply-end' });
        break;
      }
      default:
        break;
    }
    this.state = this.state === 'in-plan' || this.state === 'before-plan' ? 'failed' : 'after-reply';
    this.buffer = '';
    return events;
  }

  private step(events: ParserEvent[]): void {
    switch (this.state) {
      case 'before-plan':
        return this.expectOpen(PLAN_OPEN, 'in-plan', () => {
          this.state = 'failed';
          events.push({ type: 'format-error', code: 'FORMAT_NO_PLAN' });
        });
      case 'in-plan': {
        const close = this.buffer.indexOf(PLAN_CLOSE);
        if (close === -1) {
          if (this.buffer.length > PLAN_MAX_CHARS) {
            this.state = 'failed';
            events.push({ type: 'format-error', code: 'FORMAT_PLAN_TOO_LONG' });
          }
          return;
        }
        events.push({ type: 'plan', raw: this.buffer.slice(0, close) });
        this.buffer = this.buffer.slice(close + PLAN_CLOSE.length);
        this.state = 'before-reply';
        return;
      }
      case 'before-reply':
        // reply 가 없으면 나머지는 버린다. reply 가 비었는지는 호출한 쪽이 reply-delta 유무로 판단한다
        return this.expectOpen(REPLY_OPEN, 'in-reply', () => {
          this.state = 'after-reply';
          this.buffer = '';
        });
      case 'in-reply':
        return this.readReply(events);
      default:
        this.buffer = '';
        return;
    }
  }

  /** 앞 공백을 건너뛰고 tag 로 시작하면 next 상태로, tag 의 일부면 대기, 아니면 onMismatch */
  private expectOpen(tag: string, next: State, onMismatch: () => void): void {
    const text = this.buffer.trimStart();
    if (!text) return;
    if (text.startsWith(tag)) {
      this.buffer = text.slice(tag.length);
      this.state = next;
    } else if (!tag.startsWith(text)) {
      onMismatch();
    }
  }

  private readReply(events: ParserEvent[]): void {
    const close = this.buffer.indexOf(REPLY_CLOSE);
    if (close !== -1) {
      const text = this.normalizeStart(this.buffer.slice(0, close)).trimEnd();
      if (text) events.push({ type: 'reply-delta', text });
      events.push({ type: 'reply-end' });
      this.buffer = '';
      this.state = 'after-reply';
      return;
    }
    // 닫는 태그의 앞부분일 수 있는 끝부분과 끝 공백은 다음 청크까지 들고 있는다
    const held = partialTagSuffix(this.buffer, REPLY_CLOSE);
    const candidate = this.normalizeStart(this.buffer.slice(0, this.buffer.length - held));
    const emit = candidate.trimEnd();
    if (emit) {
      events.push({ type: 'reply-delta', text: emit });
      this.hasReplyText = true;
    }
    this.buffer = candidate.slice(emit.length) + this.buffer.slice(this.buffer.length - held);
  }

  /** reply 첫 글자 앞의 공백·줄바꿈은 버린다 */
  private normalizeStart(text: string): string {
    return this.hasReplyText ? text : text.trimStart();
  }
}
