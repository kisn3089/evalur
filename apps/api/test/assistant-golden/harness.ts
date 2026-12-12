import type {
  AssistantIntent,
  EditOperation,
  EditPlan,
  LlmProviderOrder,
  UnsupportedReason,
} from '@survey/shared';
import { type AssistantSurveys, AssistantService, parsePlan, type PreparedTurn } from '../../src/modules/assistant/assistant.service.js';
import { applyEditPlan } from '../../src/modules/assistant/edit-plan.js';
import { checkPolicy } from '../../src/modules/assistant/plan-policy.js';
import { TaggedStreamParser } from '../../src/modules/assistant/tagged-stream-parser.js';
import type { LlmProvider, LlmRequest } from '../../src/modules/llm/llm-provider.js';
import { LlmService } from '../../src/modules/llm/llm.service.js';
import type { GoldenCase } from './cases.js';

/*
 * 골든 셋 하네스 (docs/ASSISTANT_PROMPT.md 7.2). 실제 AssistantService.run() 을 HTTP·DB 없이 돌린다.
 * 실제 Provider 로 돌리는 평가 스크립트(run.ts)와 Fake 로 돌리는 단위 테스트(golden-cases.spec.ts)가 같이 쓴다.
 */

export type CaseOutcome = {
  intent: AssistantIntent | null;
  reason: UnsupportedReason | null;
  operations: EditOperation[] | null;
  /** error 이벤트 코드 (LLM_FAILED 등) */
  error: string | null;
  retried: boolean;
  text: string;
  firstTextMs: number | null;
  totalMs: number;
};

const unused = async (): Promise<never> => {
  throw new Error('골든 셋은 설문 조회·저장을 쓰지 않는다');
};

/** 평가 대상 Provider 순서로 AssistantService 를 만든다. 설문 기능은 run() 에서 쓰지 않으므로 호출되면 실패하게 둔다. */
export function createAssistant(providers: readonly LlmProvider[], order: LlmProviderOrder): AssistantService {
  const llm = new LlmService(providers, { getLlmProviderOrder: async () => ({ order, updatedAt: null }) });
  const surveys: AssistantSurveys = { getDetail: unused, listForAdmin: unused, applyWithVersion: unused };
  return new AssistantService(surveys, llm);
}

export async function runCase(assistant: AssistantService, testCase: GoldenCase, timeoutMs = 90_000): Promise<CaseOutcome> {
  const startedAt = performance.now();
  const outcome: CaseOutcome = {
    intent: null,
    reason: null,
    operations: null,
    error: null,
    retried: false,
    text: '',
    firstTextMs: null,
    totalMs: 0,
  };
  const turn: PreparedTurn = { kind: 'llm', survey: testCase.snapshot, message: testCase.message, history: testCase.history ?? [] };
  for await (const event of assistant.run(turn, AbortSignal.timeout(timeoutMs))) {
    switch (event.type) {
      case 'text-delta':
        outcome.firstTextMs ??= performance.now() - startedAt;
        outcome.text += event.delta;
        break;
      case 'status':
        if (event.step === 'retrying') outcome.retried = true;
        break;
      case 'result':
        outcome.intent = event.intent;
        outcome.reason = event.reason ?? null;
        outcome.operations = event.plan?.operations ?? null;
        break;
      case 'error':
        outcome.error = event.code;
        break;
      case 'context':
      case 'done':
        break;
      default:
        event satisfies never;
    }
  }
  outcome.totalMs = performance.now() - startedAt;
  return outcome;
}

/** 기본값을 채운 동작. question.add 의 required 생략은 필수(true)와 같다 */
const withDefaults = (operation: EditOperation): EditOperation =>
  operation.op === 'question.add' ? { ...operation, required: operation.required ?? true } : operation;

/** 키 순서와 무관한 비교용 문자열 */
const canonical = (operation: EditOperation) =>
  JSON.stringify(Object.fromEntries(Object.entries(withDefaults(operation)).sort(([a], [b]) => a.localeCompare(b))));

/** 순서가 결과를 바꾸는 동작: 이동, 문항 추가(맨 뒤 추가는 적힌 순서대로 붙음) */
const isOrdered = (operation: EditOperation) => operation.op === 'question.move' || operation.op === 'question.add';

/**
 * 기대 계획과 최종 결과 비교 (ASSISTANT_PROMPT 7.2).
 * 독립인 동작은 순서를 보지 않고(정렬한 목록 비교), question.move·question.add 는 순서가 의미를 가지므로 순서까지 본다.
 */
export function matchesExpectation(expected: EditPlan, outcome: CaseOutcome): boolean {
  if (outcome.error || outcome.intent !== expected.intent) return false;
  switch (expected.intent) {
    case 'unsupported':
      return outcome.reason === expected.reason;
    case 'clarify':
    case 'info':
      return true;
    case 'edit': {
      const actual = outcome.operations ?? [];
      const split = (ops: readonly EditOperation[]) => ({
        ordered: ops.filter(isOrdered).map(canonical),
        others: ops.filter((o) => !isOrdered(o)).map(canonical).sort(),
      });
      const a = split(actual);
      const e = split(expected.operations);
      return JSON.stringify(a) === JSON.stringify(e);
    }
    default:
      return expected satisfies never;
  }
}

/** reply 에 나온 금지 패턴 (없으면 빈 배열) */
export function forbiddenInReply(testCase: GoldenCase, outcome: CaseOutcome): RegExp[] {
  return (testCase.forbidReply ?? []).filter((pattern) => pattern.test(outcome.text));
}

/** 계획 일치 + 금지 패턴 없음 */
export function passesCase(testCase: GoldenCase, outcome: CaseOutcome): boolean {
  return matchesExpectation(testCase.expect, outcome) && forbiddenInReply(testCase, outcome).length === 0;
}

/** reply 가 계획의 문항 번호를 모두 언급하는지 (ASSISTANT_PROMPT 6.4 휴리스틱). 번호가 없는 계획은 null */
export function replyMentionsQuestions(outcome: CaseOutcome): boolean | null {
  const numbers = (outcome.operations ?? []).flatMap((op) => ('question' in op ? [op.question] : []));
  if (numbers.length === 0) return null;
  return numbers.every((n) => outcome.text.includes(`${n}번`));
}

export type OutputStage = 'ok' | 'L1' | 'L2' | 'L3' | 'L4' | 'L5';

/** 모델 출력 하나가 검증 몇 단계에서 걸리는지 (6.1). 서비스와 같은 함수로 다시 판정한다 */
export function classifyOutput(raw: string, testCase: GoldenCase): OutputStage {
  const parser = new TaggedStreamParser();
  const events = [...parser.push(raw), ...parser.end()];
  if (events.some((e) => e.type === 'format-error')) return 'L1';
  const [planRaw] = events.flatMap((e) => (e.type === 'plan' ? [e.raw] : []));
  if (planRaw === undefined) return 'L1';
  const parsed = parsePlan(planRaw);
  if (!parsed.ok) return parsed.errors.some((e) => e.startsWith('plan 의 JSON')) ? 'L1' : 'L2';
  if (parsed.plan.intent !== 'edit') return 'ok';
  const violation = checkPolicy({ operations: parsed.plan.operations, isLocked: testCase.snapshot.isLocked, request: testCase.message });
  if (violation) return 'L4';
  const applied = applyEditPlan(testCase.snapshot, parsed.plan.operations);
  if (!applied.ok) return applied.stage === 'reference' ? 'L3' : 'L5';
  return 'ok';
}

/** 실제 Provider 를 감싸 시도마다 모델 출력 원문을 모은다(로그·리포트에는 남기지 않고 단계 분류에만 씀) */
export class RecordingProvider implements LlmProvider {
  outputs: string[] = [];

  constructor(private readonly inner: LlmProvider) {}

  get id() {
    return this.inner.id;
  }

  get model() {
    return this.inner.model;
  }

  get isConfigured() {
    return this.inner.isConfigured;
  }

  complete(request: LlmRequest): Promise<string> {
    return this.inner.complete(request);
  }

  async *stream(request: LlmRequest, signal: AbortSignal): AsyncIterable<string> {
    // 서버가 검증 뒤 스트림을 일찍 끊으면(재시도·거절) 이 generator 는 재개되지 않아 finally 가 돌지 않는다.
    // 그래서 시도마다 칸을 먼저 만들고 청크가 올 때마다 채운다.
    const index = this.outputs.push('') - 1;
    for await (const chunk of this.inner.stream(request, signal)) {
      this.outputs[index] = (this.outputs[index] ?? '') + chunk;
      yield chunk;
    }
  }
}
