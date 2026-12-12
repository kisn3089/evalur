import { type EditOperation, type Question, QUESTIONS_MAX } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_SURVEY } from './assistant-prompt.js';
import { applyEditPlan, type EditPlanResult } from './edit-plan.js';

// EXAMPLE_SURVEY: Q1 single(짧았다/적절했다/길었다), Q2 multiple(멘토링/직무 교육/외부 강사 특강/사내 투어), Q3 scale, Q4 text
const run = (...operations: EditOperation[]) => applyEditPlan(EXAMPLE_SURVEY, operations);

function ok(result: EditPlanResult) {
  if (!result.ok) throw new Error(`실패: ${result.errors.join(' / ')}`);
  return result;
}
function failed(result: EditPlanResult) {
  if (result.ok) throw new Error('실패해야 합니다');
  return result;
}
const titles = (result: EditPlanResult) => ok(result).questions?.map((q) => q.title);

describe('applyEditPlan — 기본 동작', () => {
  it('보기 삭제: 결과 구조와 diff', () => {
    const result = ok(run({ op: 'option.delete', question: 2, option: 3 }));
    const q2 = result.questions?.[1];
    expect(q2 && 'options' in q2 ? q2.options.map((o) => o.label) : []).toEqual(['멘토링', '직무 교육', '사내 투어']);
    expect(result.changes).toEqual([{ kind: 'option.delete', question: 2, option: 3, label: '외부 강사 특강' }]);
    expect(result.meta).toBeNull();
  });

  it('메타만 바꾸면 questions 는 null (잠긴 설문에도 적용 가능한 형태)', () => {
    const result = ok(run({ op: 'meta.update', title: '새 제목' }));
    expect(result.questions).toBeNull();
    expect(result.meta).toEqual({ title: '새 제목' });
    expect(result.changes).toEqual([{ kind: 'meta.title', before: '2026 신입사원 온보딩 설문', after: '새 제목' }]);
  });

  it('보기 추가·문구 변경, 문항 제목·필수 변경', () => {
    const result = ok(
      run(
        { op: 'option.add', question: 1, label: '모르겠다' },
        { op: 'option.update', question: 2, option: 4, label: '사옥 투어' },
        { op: 'question.update', question: 3, title: '전체 만족도', required: false },
      ),
    );
    expect(result.changes.map((c) => c.kind)).toEqual(['question.title', 'question.required', 'option.add', 'option.update']);
    expect(result.questions?.[2]).toEqual({ type: 'scale', title: '전체 만족도', required: false });
  });
});

describe('applyEditPlan — 번호는 스냅샷 기준', () => {
  it('1번을 삭제해도 3번은 삭제 전의 3번이다 (E3)', () => {
    const result = ok(run({ op: 'question.delete', question: 1 }, { op: 'question.update', question: 3, required: false }));
    expect(titles(result)).toEqual(['도움이 된 프로그램을 모두 고르세요.', '전반적인 만족도', '개선할 점을 적어 주세요.']);
    expect(result.questions?.[1]?.required).toBe(false);
  });

  it('같은 문항의 보기 두 개를 지워도 번호가 밀리지 않는다', () => {
    const result = ok(run({ op: 'option.delete', question: 2, option: 1 }, { op: 'option.delete', question: 2, option: 2 }));
    const q2 = result.questions?.[1];
    expect(q2 && 'options' in q2 ? q2.options.map((o) => o.label) : []).toEqual(['외부 강사 특강', '사내 투어']);
  });

  it('이동의 to 는 삭제를 반영한 최종 위치다', () => {
    const result = ok(run({ op: 'question.delete', question: 1 }, { op: 'question.move', question: 4, to: 1 }));
    expect(titles(result)).toEqual(['개선할 점을 적어 주세요.', '도움이 된 프로그램을 모두 고르세요.', '전반적인 만족도']);
    expect(result.changes.at(-1)).toEqual({ kind: 'question.move', question: 4, title: '개선할 점을 적어 주세요.', to: 1 });
  });
});

describe('applyEditPlan — 참조 오류 (재시도 대상)', () => {
  it.each([
    [{ op: 'question.delete', question: 5 }, '5번 문항이 없습니다. 이 설문의 문항은 4개입니다.'],
    [{ op: 'option.delete', question: 2, option: 5 }, '2번 문항의 보기는 4개입니다. 5번을 받았습니다.'],
    [{ op: 'option.delete', question: 3, option: 1 }, '3번 문항(scale)에는 보기가 없습니다.'],
    [{ op: 'option.add', question: 4, label: '없음' }, '4번 문항(text)은 선택형이 아니라 보기를 추가할 수 없습니다.'],
    [{ op: 'question.move', question: 1, to: 5 }, '문항을 5번 위치로 옮길 수 없습니다. 삭제를 반영하면 문항은 4개입니다.'],
  ] satisfies [EditOperation, string][])('%j → 구체적인 오류', (operation, message) => {
    expect(failed(run(operation))).toEqual({ ok: false, stage: 'reference', errors: [message] });
  });

  it('충돌 4종', () => {
    expect(failed(run({ op: 'question.delete', question: 1 }, { op: 'question.update', question: 1, required: false })).errors).toEqual([
      '1번 문항을 삭제하면서 같은 문항을 수정할 수 없습니다.',
    ]);
    expect(failed(run({ op: 'question.changeType', question: 2, to: 'text' }, { op: 'option.delete', question: 2, option: 1 })).errors).toEqual([
      '2번 문항을 text(으)로 바꾸면 보기가 없어지므로 보기를 함께 수정할 수 없습니다.',
    ]);
    expect(
      failed(run({ op: 'question.changeType', question: 1, to: 'scale' }, { op: 'question.changeType', question: 1, to: 'text' })).errors,
    ).toContain('1번 문항의 유형 변경이 두 번 있습니다.');
    expect(failed(run({ op: 'question.move', question: 1, to: 2 }, { op: 'question.move', question: 3, to: 1 })).errors).toEqual([
      '문항 이동은 한 번에 하나만 할 수 있습니다.',
    ]);
  });

  it('삭제할 보기를 같은 계획에서 수정하면 충돌', () => {
    expect(
      failed(run({ op: 'option.delete', question: 1, option: 2 }, { op: 'option.update', question: 1, option: 2, label: '보통' })).errors,
    ).toEqual(['1번 문항의 2번 보기를 삭제하면서 수정할 수 없습니다.']);
  });
});

describe('applyEditPlan — 유형 변경 표 (ASSISTANT_DESIGN 3.4)', () => {
  it('선택형 → 척도: 보기가 사라지고 경고를 낸다 (P2)', () => {
    const result = ok(run({ op: 'question.changeType', question: 1, to: 'scale' }));
    expect(result.questions?.[0]).toEqual({ type: 'scale', title: '온보딩 기간은 적절했나요?', required: true });
    expect(result.changes).toEqual([
      {
        kind: 'question.type',
        question: 1,
        title: '온보딩 기간은 적절했나요?',
        before: 'single_choice',
        after: 'scale',
        removedOptions: ['짧았다', '적절했다', '길었다'],
        addedOptions: [],
      },
    ]);
    expect(result.warnings).toEqual(['1번 문항의 보기 3개가 삭제됩니다.']);
  });

  it('단일 ↔ 다중: 보기를 유지한다', () => {
    const result = ok(run({ op: 'question.changeType', question: 2, to: 'single_choice' }));
    const q2 = result.questions?.[1];
    expect(q2?.type).toBe('single_choice');
    expect(q2 && 'options' in q2 ? q2.options : []).toHaveLength(4);
    expect(result.warnings).toEqual([]);
  });

  it('주관식 → 선택형: 보기 2개 이상이면 그 보기로, 없으면 참조 오류 (모델이 clarify 하도록)', () => {
    const result = ok(run({ op: 'question.changeType', question: 4, to: 'single_choice', options: ['없음', '있음'] }));
    expect(result.questions?.[3]).toEqual({ type: 'single_choice', title: '개선할 점을 적어 주세요.', required: false, options: [{ label: '없음' }, { label: '있음' }] });

    const missing = failed(run({ op: 'question.changeType', question: 4, to: 'single_choice' }));
    expect(missing.stage).toBe('reference');
    expect(missing.errors[0]).toContain('보기 문구가 2개 이상 필요합니다');
  });

  it('주관식 → 선택형으로 바꾸면서 보기를 추가할 수 있다', () => {
    const result = ok(
      run({ op: 'question.changeType', question: 4, to: 'multiple_choice', options: ['A', 'B'] }, { op: 'option.add', question: 4, label: 'C' }),
    );
    const q4 = result.questions?.[3];
    expect(q4 && 'options' in q4 ? q4.options.map((o) => o.label) : []).toEqual(['A', 'B', 'C']);
  });

  it('같은 유형, 선택형끼리 보기 지정, 비선택형에 보기 지정은 참조 오류', () => {
    expect(failed(run({ op: 'question.changeType', question: 3, to: 'scale' })).errors).toEqual(['3번 문항은 이미 scale 유형입니다.']);
    expect(failed(run({ op: 'question.changeType', question: 1, to: 'multiple_choice', options: ['a', 'b'] })).stage).toBe('reference');
    expect(failed(run({ op: 'question.changeType', question: 1, to: 'text', options: ['a'] })).stage).toBe('reference');
  });
});

describe('applyEditPlan — 문항 추가', () => {
  it('위치를 말하지 않으면 맨 뒤에, 필수 여부를 말하지 않으면 필수로 추가한다', () => {
    const result = ok(run({ op: 'question.add', type: 'scale', title: '추천 의향' }));
    expect(result.questions?.at(-1)).toEqual({ type: 'scale', title: '추천 의향', required: true });
    expect(result.changes).toEqual([{ kind: 'question.add', to: 5, type: 'scale', title: '추천 의향', required: true, options: [] }]);
  });

  it('선택형은 보기와 함께, to 위치에 넣는다', () => {
    const result = ok(run({ op: 'question.add', type: 'single_choice', title: '근무지', required: false, options: ['본사', '지사'], to: 2 }));
    expect(titles(result)?.slice(0, 3)).toEqual(['온보딩 기간은 적절했나요?', '근무지', '도움이 된 프로그램을 모두 고르세요.']);
    expect(result.questions?.[1]).toEqual({ type: 'single_choice', title: '근무지', required: false, options: [{ label: '본사' }, { label: '지사' }] });
  });

  it('to 는 삭제·추가를 반영한 최종 위치이고, 맨 뒤 추가는 적힌 순서대로 붙는다', () => {
    const result = ok(
      run(
        { op: 'question.add', type: 'text', title: 'C', to: 5 },
        { op: 'question.delete', question: 1 },
        { op: 'question.add', type: 'text', title: 'A' },
        { op: 'question.add', type: 'text', title: 'B' },
      ),
    );
    // 4개 - 삭제 1 + 추가 3 = 6개. C 는 5번째, A·B 는 C 보다 먼저 맨 뒤에 붙었다가 C 가 끼어든다
    expect(titles(result)).toEqual(['도움이 된 프로그램을 모두 고르세요.', '전반적인 만족도', '개선할 점을 적어 주세요.', 'A', 'C', 'B']);
    expect(result.changes.flatMap((c) => (c.kind === 'question.add' ? [[c.title, c.to]] : []))).toEqual([
      ['A', 4],
      ['B', 6],
      ['C', 5],
    ]);
  });

  it('맨 뒤 추가와 이동을 함께 쓰면 이동이 추가를 반영한 목록 기준이다', () => {
    const result = ok(run({ op: 'question.add', type: 'scale', title: '추천 의향' }, { op: 'question.move', question: 1, to: 5 }));
    expect(titles(result)).toEqual(['도움이 된 프로그램을 모두 고르세요.', '전반적인 만족도', '개선할 점을 적어 주세요.', '추천 의향', '온보딩 기간은 적절했나요?']);
    expect(result.changes).toContainEqual({ kind: 'question.add', to: 4, type: 'scale', title: '추천 의향', required: true, options: [] });
  });

  it.each([
    [
      [{ op: 'question.add', type: 'single_choice', title: '근무지', options: ['본사'] }],
      'single_choice 문항 「근무지」을 추가하려면 보기 문구가 2개 이상 필요합니다. 사용자가 보기를 적지 않았다면 intent 를 "clarify"로 하세요.',
    ],
    [[{ op: 'question.add', type: 'text', title: '의견', options: ['a', 'b'] }], 'text 문항에는 보기를 넣을 수 없습니다. options 를 빼세요.'],
    [[{ op: 'question.add', type: 'scale', title: '추천 의향', to: 6 }], '문항을 6번 위치에 추가할 수 없습니다. 삭제·추가를 반영하면 문항은 5개입니다.'],
    [
      [
        { op: 'question.add', type: 'scale', title: '추천 의향', to: 1 },
        { op: 'question.move', question: 2, to: 3 },
      ],
      '문항 이동과 위치를 정한 문항 추가는 합쳐서 한 번에 하나만 할 수 있습니다.',
    ],
  ] satisfies [EditOperation[], string][])('참조 오류: %j', (operations, message) => {
    expect(failed(run(...operations))).toEqual({ ok: false, stage: 'reference', errors: [message] });
  });

  it('결과 규칙 위반은 "추가할 문항 「제목」"으로 알린다', () => {
    const result = failed(run({ op: 'question.add', type: 'single_choice', title: '근무지', options: ['본사', '본사'] }));
    expect(result).toEqual({ ok: false, stage: 'result', errors: ['추가할 문항 「근무지」: 같은 보기가 이미 있습니다.'] });
  });

  it(`문항이 ${QUESTIONS_MAX}개를 넘으면 결과 오류`, () => {
    const questions: Question[] = Array.from({ length: QUESTIONS_MAX }, (_, i) => ({
      id: i + 1,
      type: 'text',
      title: `문항 ${i + 1}`,
      required: false,
      position: i + 1,
      options: [],
    }));
    const result = applyEditPlan({ ...EXAMPLE_SURVEY, questions }, [{ op: 'question.add', type: 'scale', title: '추천 의향' }]);
    expect(result).toEqual({ ok: false, stage: 'result', errors: [`문항은 ${QUESTIONS_MAX}개까지 추가할 수 있습니다.`] });
  });
});

describe('applyEditPlan — 결과 검증 (사용자에게 이유를 알림)', () => {
  it('보기를 지워 2개 미만이 되면 화면용 Zod 메시지 (P4)', () => {
    const result = failed(run({ op: 'option.delete', question: 1, option: 1 }, { op: 'option.delete', question: 1, option: 2 }));
    expect(result).toEqual({ ok: false, stage: 'result', errors: ['1번 문항: 선택형 문항은 보기를 2개 이상 입력해 주세요.'] });
  });

  it('같은 보기 문구가 생기면 중복 오류', () => {
    expect(failed(run({ op: 'option.update', question: 1, option: 1, label: '길었다' })).errors).toEqual(['1번 문항: 같은 보기가 이미 있습니다.']);
  });

  it('모든 문항을 지우면 문항 1개 이상 규칙', () => {
    const all: EditOperation[] = [1, 2, 3, 4].map((question) => ({ op: 'question.delete', question }));
    expect(failed(run(...all)).errors).toEqual(['문항을 1개 이상 추가해 주세요.']);
  });

  it('바뀌는 것이 없으면 결과 오류', () => {
    expect(failed(run({ op: 'question.update', question: 1, required: true })).errors).toEqual(['요청한 내용이 지금 설문과 같아서 바뀌는 것이 없습니다.']);
  });
});
