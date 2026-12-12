import '@survey/shared';
import { surveyCreateSchema, surveyStructureSchema, type AdminSurveyDetail } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { fieldErrorsFromIssues } from '@/lib/form/field-errors';
import {
  createInitialState,
  type EditorAction,
  editorReducer,
  type EditorState,
  isDirty,
  stateFromDetail,
  toCreateRequest,
  toStructureRequest,
} from './editor-state';

const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, state);
const keyOf = (state: EditorState, index: number) => {
  const q = state.questions[index];
  if (!q) throw new Error(`문항 ${index} 가 없습니다`);
  return q.key;
};

const detail: AdminSurveyDetail = {
  id: 1,
  title: '설문',
  description: '',
  status: 'draft',
  isLocked: false,
  responseCount: 0,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  questions: [
    { id: 10, type: 'single_choice', title: 'q1', required: true, position: 1, options: [
      { id: 100, label: 'A', position: 1 },
      { id: 101, label: 'B', position: 2 },
    ] },
    { id: 11, type: 'text', title: 'q2', required: false, position: 2, options: [] },
  ],
};

describe('editorReducer', () => {
  it('초기 상태는 빈 보기 2개의 단일 선택 문항 1개', () => {
    const s = createInitialState();
    expect(s.questions).toHaveLength(1);
    expect(s.questions[0]?.options).toHaveLength(2);
    expect(isDirty(s)).toBe(false);
  });

  it('메타 변경은 dirty.meta 만, 문항 변경은 dirty.structure 만 켠다', () => {
    const s = stateFromDetail(detail);
    expect(run(s, { type: 'meta/set', field: 'title', value: 'x' }).dirty).toEqual({ meta: true, structure: false });
    expect(run(s, { type: 'question/set', key: keyOf(s, 0), patch: { required: false } }).dirty).toEqual({
      meta: false,
      structure: true,
    });
  });

  it('선택형 문항을 추가하면 빈 보기 2개, 주관식은 보기 없음. key 는 모두 고유', () => {
    const s = run(createInitialState(), { type: 'question/add', questionType: 'multiple_choice' }, {
      type: 'question/add',
      questionType: 'text',
    });
    expect(s.questions.map((q) => [q.type, q.options.length])).toEqual([
      ['single_choice', 2],
      ['multiple_choice', 2],
      ['text', 0],
    ]);
    const keys = s.questions.flatMap((q) => [q.key, ...q.options.map((o) => o.key)]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('문항 이동: 위·아래, 양 끝에서는 변화 없음', () => {
    const s = stateFromDetail(detail);
    const [first, second] = [keyOf(s, 0), keyOf(s, 1)];
    expect(run(s, { type: 'question/move', key: second, direction: -1 }).questions.map((q) => q.key)).toEqual([
      second,
      first,
    ]);
    expect(run(s, { type: 'question/move', key: first, direction: -1 })).toBe(s);
    expect(run(s, { type: 'question/move', key: second, direction: 1 })).toBe(s);
  });

  it('유형 변경: 선택형끼리는 보기 유지, 비선택형으로는 보기 삭제, 다시 선택형이면 빈 보기 2개', () => {
    const s = stateFromDetail(detail);
    const k = keyOf(s, 0);
    const multi = run(s, { type: 'question/changeType', key: k, questionType: 'multiple_choice' });
    expect(multi.questions[0]?.options.map((o) => o.label)).toEqual(['A', 'B']);

    const scale = run(multi, { type: 'question/changeType', key: k, questionType: 'scale' });
    expect(scale.questions[0]?.options).toEqual([]);

    const back = run(scale, { type: 'question/changeType', key: k, questionType: 'single_choice' });
    expect(back.questions[0]?.options.map((o) => o.label)).toEqual(['', '']);
  });

  it('보기 추가·수정·삭제', () => {
    const s = stateFromDetail(detail);
    const qk = keyOf(s, 0);
    const added = run(s, { type: 'option/add', questionKey: qk });
    const newKey = added.questions[0]?.options[2]?.key ?? '';
    const edited = run(added, { type: 'option/set', questionKey: qk, optionKey: newKey, label: 'C' });
    expect(edited.questions[0]?.options.map((o) => o.label)).toEqual(['A', 'B', 'C']);
    const removed = run(edited, { type: 'option/remove', questionKey: qk, optionKey: newKey });
    expect(removed.questions[0]?.options.map((o) => o.label)).toEqual(['A', 'B']);
  });
});

describe('toCreateRequest / toStructureRequest', () => {
  it('상세 → 편집기 → 요청이 shared 스키마를 통과하고 원래 구조와 같다', () => {
    const req = toStructureRequest(stateFromDetail(detail));
    const parsed = surveyStructureSchema.parse(req);
    expect(parsed.questions).toEqual([
      { type: 'single_choice', title: 'q1', required: true, options: [{ label: 'A' }, { label: 'B' }] },
      { type: 'text', title: 'q2', required: false },
    ]);
  });

  it('빈 새 설문은 화면 검증에서 서버와 같은 경로로 에러가 난다', () => {
    const result = surveyCreateSchema.safeParse(toCreateRequest(createInitialState()));
    expect(result.success).toBe(false);
    const errors = fieldErrorsFromIssues(result.error?.issues ?? []);
    expect(Object.keys(errors).sort()).toEqual([
      'questions.0.options.0.label',
      'questions.0.options.1.label',
      'questions.0.title',
      'title',
    ]);
  });
});
