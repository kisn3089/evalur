import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type AdminSurveyDetail,
  type AssistantIntent,
  type AssistantApplyRequest,
  type AssistantMessageRequest,
  type AssistantPlanView,
  type AssistantStreamEvent,
  type AssistantTurn,
  type EditPlan,
  editPlanSchema,
  type LlmProvider as LlmProviderId,
  type UnsupportedReason,
} from '@survey/shared';
import { AppException } from '../../common/errors/app.exception.js';
import { ASSISTANT_MAX_ATTEMPTS, ASSISTANT_STREAM_TIMEOUT_MS } from '../../config/constants.js';
import { describeLlmError } from '../llm/llm-error.js';
import { LlmService, type LlmStream } from '../llm/llm.service.js';
import { SurveysService } from '../surveys/surveys.service.js';
import { buildAssistantRequest, type RepairContext } from './assistant-prompt.js';
import { applyEditPlan, isStructuralOperation } from './edit-plan.js';
import { checkPolicy } from './plan-policy.js';
import {
  fallbackReply,
  missingTargetMessage,
  PLAN_FAILED_MESSAGE,
  refusalMessage,
  STREAM_INTERRUPTED_MESSAGE,
} from './policy-messages.js';
import { type FormatErrorCode, type ParserEvent, TaggedStreamParser } from './tagged-stream-parser.js';
import { resolveTarget } from './target-resolver.js';

/** prepare() 의 결과. immediate 는 LLM 을 부르지 않고 서버가 바로 답하는 턴(대상 없음, 여러 설문) */
export type PreparedTurn =
  | { kind: 'immediate'; text: string; intent: AssistantIntent; reason?: UnsupportedReason }
  | { kind: 'llm'; survey: AdminSurveyDetail; message: string; history: readonly AssistantTurn[] };

/** 어시스턴트가 쓰는 설문 기능. 평가 스크립트·테스트가 DB 없이 가짜를 넘길 수 있게 필요한 메서드만 받는다 */
export type AssistantSurveys = Pick<SurveysService, 'getDetail' | 'listForAdmin' | 'applyWithVersion'>;

type AttemptOutcome = { kind: 'finished' } | { kind: 'retry'; output: string; errors: string[] };

/** <plan> 검증 결과 (ASSISTANT_PROMPT 6.1) */
type PlanVerdict =
  | { kind: 'accept'; planView: AssistantPlanView | null }
  /** L1~L3: 모델 실수 → 오류를 붙여 재시도 */
  | { kind: 'retry'; errors: string[] }
  /** L4·unsupported: 서버 고정 문구로 거절 */
  | { kind: 'refuse'; reason: UnsupportedReason }
  /** L5: 결과가 편집 규칙을 어김 → 이유를 그대로 알리고 되묻기로 끝냄 */
  | { kind: 'explain'; text: string };

/** 한 번의 시도 동안 쌓이는 상태 */
type AttemptState = {
  survey: AdminSurveyDetail;
  /** 이번 사용자 메시지 (근거 검사 P6 기준) */
  request: string;
  attempt: number;
  provider: LlmProviderId;
  model: string;
  plan: EditPlan | null;
  planView: AssistantPlanView | null;
  hasReply: boolean;
  output: string;
};

/** 최근 설문 제안 개수 (P8) */
const RECENT_SURVEYS = 5;

const FORMAT_ERROR_TEXT: Record<FormatErrorCode, string> = {
  FORMAT_NO_PLAN: '출력이 <plan> 으로 시작하지 않았습니다. 다른 텍스트 없이 <plan> 부터 출력하세요.',
  FORMAT_UNCLOSED_PLAN: '<plan> 이 </plan> 으로 닫히지 않았습니다.',
  FORMAT_PLAN_TOO_LONG: 'plan 이 너무 깁니다. <plan> 안에는 JSON 한 개만 넣으세요.',
};

/** L1(JSON)·L2(스키마) 검증. 실패하면 재시도 프롬프트에 넣을 구체적인 오류 문장을 돌려준다 */
export function parsePlan(raw: string): { ok: true; plan: EditPlan } | { ok: false; errors: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    return { ok: false, errors: [`plan 의 JSON 을 해석할 수 없습니다: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const result = editPlanSchema.safeParse(json);
  if (result.success) return { ok: true, plan: result.data };
  return { ok: false, errors: result.error.issues.map((i) => `${i.path.join('.') || '(전체)'}: ${i.message}`) };
}

const toContext = (survey: AdminSurveyDetail) => ({
  id: survey.id,
  title: survey.title,
  status: survey.status,
  isLocked: survey.isLocked,
  responseCount: survey.responseCount,
  updatedAt: survey.updatedAt,
});

/**
 * 설문 편집 어시스턴트 (docs/ASSISTANT_DESIGN.md 2장).
 * 대상 결정 → 스냅샷 → 스트림 → <plan> 검증(L1~L5)·재시도 → reply 스트리밍 → result(plan) → apply.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    @Inject(SurveysService) private readonly surveys: AssistantSurveys,
    @Inject(LlmService) private readonly llm: LlmService,
  ) {}

  /** SSE 헤더를 보내기 전 단계. 여기서 던진 예외는 일반 JSON 에러 응답이 된다(503, 404). */
  async prepare(request: AssistantMessageRequest): Promise<PreparedTurn> {
    if (!(await this.llm.isEnabled())) {
      throw new AppException('LLM_DISABLED', { message: 'LLM API 키가 설정되지 않아 편집 어시스턴트를 사용할 수 없습니다.' });
    }
    const target = resolveTarget(request.message, request.surveyId);
    switch (target.kind) {
      case 'missing': {
        const { items: recent } = await this.surveys.listForAdmin({ page: 1, pageSize: RECENT_SURVEYS });
        return { kind: 'immediate', intent: 'clarify', text: missingTargetMessage(recent) };
      }
      case 'multiple':
        return {
          kind: 'immediate',
          intent: 'unsupported',
          reason: 'multiple_surveys',
          text: refusalMessage('multiple_surveys', null),
        };
      case 'found':
        return {
          kind: 'llm',
          survey: await this.surveys.getDetail(target.surveyId),
          message: request.message,
          history: request.history,
        };
      default:
        return target satisfies never;
    }
  }

  async *run(turn: PreparedTurn, signal: AbortSignal): AsyncGenerator<AssistantStreamEvent> {
    if (turn.kind === 'immediate') {
      yield { type: 'text-delta', delta: turn.text };
      yield { type: 'result', intent: turn.intent, ...(turn.reason ? { reason: turn.reason } : {}) };
      yield { type: 'done', provider: null, model: null };
      return;
    }

    yield { type: 'context', survey: toContext(turn.survey) };
    const startedAt = Date.now();
    const failures: string[] = [];
    let repair: RepairContext | undefined;
    for (let attempt = 1; attempt <= ASSISTANT_MAX_ATTEMPTS; attempt += 1) {
      yield { type: 'status', step: attempt === 1 ? 'planning' : 'retrying', attempt };
      const outcome = yield* this.attempt(turn, attempt, repair, signal);
      if (outcome.kind === 'finished' || signal.aborted) {
        this.logger.log(`survey=${turn.survey.id} attempts=${attempt} failures=[${failures.join(',')}] totalMs=${Date.now() - startedAt}`);
        return;
      }
      failures.push(...outcome.errors.map((e) => e.split(':')[0] ?? e));
      repair = { previousOutput: outcome.output, errors: outcome.errors };
    }
    this.logger.warn(`survey=${turn.survey.id} 형식 검증 실패로 중단 failures=[${failures.join(',')}]`);
    yield { type: 'error', code: 'LLM_FAILED', message: PLAN_FAILED_MESSAGE };
  }

  /** 한 번의 LLM 호출. 검증에 실패하면 남은 스트림을 끊고 재시도 정보를 돌려준다. */
  private async *attempt(
    turn: Extract<PreparedTurn, { kind: 'llm' }>,
    attempt: number,
    repair: RepairContext | undefined,
    signal: AbortSignal,
  ): AsyncGenerator<AssistantStreamEvent, AttemptOutcome> {
    const early = new AbortController();
    const attemptSignal = AbortSignal.any([signal, early.signal, AbortSignal.timeout(ASSISTANT_STREAM_TIMEOUT_MS)]);

    let stream: LlmStream;
    try {
      stream = await this.llm.openStream(buildAssistantRequest({ ...turn, repair }), attemptSignal);
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
      if (!signal.aborted) yield { type: 'error', code: error.code, message: error.message };
      return { kind: 'finished' };
    }

    const state: AttemptState = {
      survey: turn.survey,
      request: turn.message,
      attempt,
      provider: stream.provider,
      model: stream.model,
      plan: null,
      planView: null,
      hasReply: false,
      output: '',
    };
    const parser = new TaggedStreamParser();
    try {
      for await (const chunk of stream.chunks) {
        state.output += chunk;
        const step = this.consume(parser.push(chunk), state);
        yield* step.emit;
        if (step.stop) {
          early.abort();
          return step.stop;
        }
      }
    } catch (error) {
      if (signal.aborted) return { kind: 'finished' };
      this.logger.warn(`[${state.provider}/${state.model}] 스트림 중단 — ${describeLlmError(error)}`);
      yield { type: 'error', code: 'LLM_FAILED', message: STREAM_INTERRUPTED_MESSAGE };
      return { kind: 'finished' };
    }

    const last = this.consume(parser.end(), state);
    yield* last.emit;
    if (last.stop) return last.stop;
    if (!state.plan) return { kind: 'retry', output: state.output, errors: [FORMAT_ERROR_TEXT.FORMAT_NO_PLAN] };
    yield* this.finish(state, state.plan.intent);
    return { kind: 'finished' };
  }

  /** 파서 이벤트 → 사용자에게 보낼 이벤트. plan 은 reply 보다 먼저 오므로 reply-delta 는 항상 검증을 통과한 뒤다. */
  private consume(events: readonly ParserEvent[], state: AttemptState): { emit: AssistantStreamEvent[]; stop?: AttemptOutcome } {
    const emit: AssistantStreamEvent[] = [];
    for (const event of events) {
      switch (event.type) {
        case 'format-error':
          return { emit, stop: { kind: 'retry', output: state.output, errors: [FORMAT_ERROR_TEXT[event.code]] } };
        case 'plan': {
          emit.push({ type: 'status', step: 'validating', attempt: state.attempt });
          const parsed = parsePlan(event.raw);
          if (!parsed.ok) return { emit, stop: { kind: 'retry', output: state.output, errors: parsed.errors } };
          const verdict = this.judge(parsed.plan, state);
          switch (verdict.kind) {
            case 'retry':
              return { emit, stop: { kind: 'retry', output: state.output, errors: verdict.errors } };
            case 'refuse': {
              // 모델 reply 대신 서버 고정 문구로 거절한다 (ASSISTANT_DESIGN 4.3)
              const text = refusalMessage(verdict.reason, { surveyId: state.survey.id, responseCount: state.survey.responseCount });
              emit.push({ type: 'text-delta', delta: text }, ...this.finish({ ...state, hasReply: true }, 'unsupported', verdict.reason));
              return { emit, stop: { kind: 'finished' } };
            }
            case 'explain':
              emit.push({ type: 'text-delta', delta: verdict.text }, ...this.finish({ ...state, hasReply: true }, 'clarify'));
              return { emit, stop: { kind: 'finished' } };
            case 'accept':
              state.plan = parsed.plan;
              state.planView = verdict.planView;
              break;
            default:
              return verdict satisfies never;
          }
          break;
        }
        case 'reply-delta':
          if (state.plan) {
            emit.push({ type: 'text-delta', delta: event.text });
            state.hasReply = true;
          }
          break;
        case 'reply-end':
          // reply 뒤의 군더더기는 기다리지 않는다
          if (state.plan) {
            emit.push(...this.finish(state, state.plan.intent));
            return { emit, stop: { kind: 'finished' } };
          }
          break;
        default:
          return event satisfies never;
      }
    }
    return { emit };
  }

  /**
   * L2 를 통과한 계획을 L4(정책) → L3(참조·충돌) → L5(결과) 순서로 판정한다.
   * 정책을 먼저 보는 이유: 잠긴 설문에서 번호가 틀린 계획을 재시도해 봐야 결국 거절이라 호출만 낭비된다.
   */
  private judge(plan: EditPlan, state: AttemptState): PlanVerdict {
    switch (plan.intent) {
      case 'unsupported':
        return { kind: 'refuse', reason: plan.reason };
      case 'clarify':
      case 'info':
        return { kind: 'accept', planView: null };
      case 'edit': {
        const violation = checkPolicy({ operations: plan.operations, isLocked: state.survey.isLocked, request: state.request });
        if (violation) return { kind: 'refuse', reason: violation };
        const applied = applyEditPlan(state.survey, plan.operations);
        if (!applied.ok) {
          return applied.stage === 'reference' ? { kind: 'retry', errors: applied.errors } : { kind: 'explain', text: applied.errors.join('\n') };
        }
        return {
          kind: 'accept',
          planView: {
            surveyId: state.survey.id,
            baseUpdatedAt: state.survey.updatedAt,
            operations: plan.operations,
            changes: applied.changes,
            warnings: applied.warnings,
          },
        };
      }
      default:
        return plan satisfies never;
    }
  }

  /**
   * 관리자가 [적용]한 변경안을 저장한다 (ASSISTANT_DESIGN 4.2).
   * 클라이언트가 보낸 operations 를 믿지 않고, 잠금·버전을 확인한 트랜잭션 안에서 현재 구조에 다시 검증한다.
   */
  async apply(request: AssistantApplyRequest): Promise<AdminSurveyDetail> {
    return this.surveys.applyWithVersion(request.surveyId, request.baseUpdatedAt, (current) => {
      if (current.isLocked && request.operations.some(isStructuralOperation)) throw new AppException('SURVEY_LOCKED');
      const applied = applyEditPlan(current, request.operations);
      if (!applied.ok) throw new AppException('EDIT_PLAN_INVALID', { details: { operations: applied.errors } });
      return { meta: applied.meta, questions: applied.questions };
    });
  }

  private finish(state: AttemptState, intent: AssistantIntent, reason?: UnsupportedReason): AssistantStreamEvent[] {
    const events: AssistantStreamEvent[] = [];
    if (!state.hasReply && intent !== 'unsupported') events.push({ type: 'text-delta', delta: fallbackReply(intent) });
    const plan = intent === 'edit' && state.planView ? { plan: state.planView } : {};
    events.push(
      { type: 'result', intent, ...(reason ? { reason } : {}), ...plan },
      { type: 'done', provider: state.provider, model: state.model },
    );
    return events;
  }
}
