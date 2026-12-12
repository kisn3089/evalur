import { describe, expect, it } from 'vitest';
import '../index.js';
import { ASSISTANT_HISTORY_MAX, ASSISTANT_MAX_OPERATIONS, ASSISTANT_MESSAGE_MAX } from '../constants.js';
import {
  assistantApplyRequestSchema,
  assistantMessageRequestSchema,
  assistantStreamEventSchema,
  editChangeSchema,
  editPlanSchema,
} from './assistant.js';

describe('editPlanSchema', () => {
  it('edit 계획: op 갈래별 필드를 받는다', () => {
    const plan = editPlanSchema.parse({
      intent: 'edit',
      operations: [
        { op: 'option.delete', question: 3, option: 3 },
        { op: 'question.changeType', question: 2, to: 'scale' },
        { op: 'option.update', question: 1, option: 2, label: '  사옥 투어 ' },
      ],
    });
    expect(plan.intent === 'edit' && plan.operations[2]).toEqual({ op: 'option.update', question: 1, option: 2, label: '사옥 투어' });
  });

  it.each([
    ['번호 0', { op: 'question.delete', question: 0 }],
    ['소수 번호', { op: 'question.delete', question: 1.5 }],
    ['없는 op', { op: 'question.copy', question: 1 }],
    ['제목 없는 question.add', { op: 'question.add', type: 'scale' }],
    ['위치 0 인 question.add', { op: 'question.add', type: 'scale', title: '추천 의향', to: 0 }],
    ['없는 유형', { op: 'question.changeType', question: 1, to: 'ranking' }],
    ['빈 보기 문구', { op: 'option.add', question: 1, label: '  ' }],
    ['바꿀 것이 없는 meta.update', { op: 'meta.update' }],
    ['바꿀 것이 없는 question.update', { op: 'question.update', question: 1 }],
  ])('%s 는 거부', (_name, operation) => {
    expect(editPlanSchema.safeParse({ intent: 'edit', operations: [operation] }).success).toBe(false);
  });

  it('question.add: 유형·제목만 필수이고 required·options·to 는 선택', () => {
    const plan = editPlanSchema.parse({
      intent: 'edit',
      operations: [
        { op: 'question.add', type: 'scale', title: ' 추천 의향 ' },
        { op: 'question.add', type: 'single_choice', title: '근무지', required: false, options: ['본사', '지사'], to: 1 },
      ],
    });
    expect(plan.intent === 'edit' && plan.operations).toEqual([
      { op: 'question.add', type: 'scale', title: '추천 의향' },
      { op: 'question.add', type: 'single_choice', title: '근무지', required: false, options: ['본사', '지사'], to: 1 },
    ]);
  });

  it(`동작은 1 ~ ${ASSISTANT_MAX_OPERATIONS}개`, () => {
    const op = { op: 'question.delete', question: 1 };
    expect(editPlanSchema.safeParse({ intent: 'edit', operations: [] }).success).toBe(false);
    expect(editPlanSchema.safeParse({ intent: 'edit', operations: Array(ASSISTANT_MAX_OPERATIONS).fill(op) }).success).toBe(true);
    expect(editPlanSchema.safeParse({ intent: 'edit', operations: Array(ASSISTANT_MAX_OPERATIONS + 1).fill(op) }).success).toBe(false);
  });

  it('unsupported 는 정해진 reason 만 받는다', () => {
    expect(editPlanSchema.parse({ intent: 'unsupported', reason: 'generate_text' })).toEqual({
      intent: 'unsupported',
      reason: 'generate_text',
    });
    expect(editPlanSchema.safeParse({ intent: 'unsupported', reason: 'because' }).success).toBe(false);
    expect(editPlanSchema.safeParse({ intent: 'unsupported' }).success).toBe(false);
  });
});

describe('assistantMessageRequestSchema', () => {
  it('surveyId·history 는 기본값이 있다', () => {
    expect(assistantMessageRequestSchema.parse({ message: ' 3번 지워줘 ' })).toEqual({
      message: '3번 지워줘',
      surveyId: null,
      history: [],
    });
  });

  it('빈 메시지, 너무 긴 메시지, 너무 긴 history 는 거부', () => {
    expect(assistantMessageRequestSchema.safeParse({ message: '   ' }).success).toBe(false);
    expect(assistantMessageRequestSchema.safeParse({ message: 'a'.repeat(ASSISTANT_MESSAGE_MAX + 1) }).success).toBe(false);
    const turn = { role: 'user', content: 'x' };
    expect(
      assistantMessageRequestSchema.safeParse({ message: 'x', history: Array(ASSISTANT_HISTORY_MAX + 1).fill(turn) }).success,
    ).toBe(false);
  });
});

describe('assistantStreamEventSchema', () => {
  it('type 으로 구분한다', () => {
    expect(assistantStreamEventSchema.parse({ type: 'text-delta', delta: '삭제' }).type).toBe('text-delta');
    expect(assistantStreamEventSchema.parse({ type: 'done', provider: null, model: null }).type).toBe('done');
    expect(assistantStreamEventSchema.safeParse({ type: 'text-delta', delta: '' }).success).toBe(false);
    expect(assistantStreamEventSchema.safeParse({ type: 'plan' }).success).toBe(false);
  });
});

describe('편집 변경안 (8-②)', () => {
  const plan = {
    surveyId: 4,
    baseUpdatedAt: '2026-12-06T00:00:00.123Z',
    operations: [{ op: 'option.delete', question: 3, option: 3 }],
    changes: [{ kind: 'option.delete', question: 3, option: 3, label: '모름' }],
    warnings: [],
  };

  it('result 이벤트는 edit 일 때 plan 을 싣는다', () => {
    const event = assistantStreamEventSchema.parse({ type: 'result', intent: 'edit', plan });
    expect(event.type === 'result' && event.plan?.changes).toHaveLength(1);
    expect(assistantStreamEventSchema.safeParse({ type: 'result', intent: 'edit', plan: { ...plan, changes: [] } }).success).toBe(false);
  });

  it('유형 변경 diff 는 enum 값과 사라지는·새 보기를 담는다', () => {
    expect(
      editChangeSchema.parse({
        kind: 'question.type',
        question: 1,
        title: '만족하나요?',
        before: 'single_choice',
        after: 'scale',
        removedOptions: ['예', '아니오'],
        addedOptions: [],
      }).kind,
    ).toBe('question.type');
  });

  it('apply 요청은 ISO 시각과 동작 1개 이상이 필요하다', () => {
    expect(assistantApplyRequestSchema.safeParse({ surveyId: 4, baseUpdatedAt: plan.baseUpdatedAt, operations: plan.operations }).success).toBe(true);
    expect(assistantApplyRequestSchema.safeParse({ surveyId: 4, baseUpdatedAt: 'yesterday', operations: plan.operations }).success).toBe(false);
    expect(assistantApplyRequestSchema.safeParse({ surveyId: 4, baseUpdatedAt: plan.baseUpdatedAt, operations: [] }).success).toBe(false);
  });
});
