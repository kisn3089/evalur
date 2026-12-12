import {
  type AdminSurveyDetail,
  type EditChange,
  type EditOperation,
  isChoiceQuestion,
  OPTIONS_MIN,
  type QuestionInput,
  type QuestionType,
  surveyMetaUpdateSchema,
  surveyStructureSchema,
} from '@survey/shared';

/*
 * 편집 계획 적용 (docs/ASSISTANT_DESIGN.md 3.2~3.4). 순수 함수.
 * 번호는 모두 스냅샷(변경 전) 기준이다. 참조를 먼저 전부 해석·검사한 뒤 적용하므로, 앞 동작 때문에 번호가 밀리지 않는다.
 * 오류 문장은 재시도 프롬프트에 그대로 들어가므로 실제 개수·받은 값을 담는다(ASSISTANT_PROMPT 6.3).
 */

export type EditSnapshot = Pick<AdminSurveyDetail, 'title' | 'description' | 'questions'>;
export type MetaPatch = { title?: string; description?: string };

export type EditPlanResult =
  | {
      ok: true;
      meta: MetaPatch | null;
      /** 구조 동작이 없으면 null (메타만 바뀜 → 잠긴 설문에도 적용 가능) */
      questions: QuestionInput[] | null;
      changes: EditChange[];
      warnings: string[];
    }
  /** reference: 번호·충돌 오류(모델 실수 → 재시도), result: 결과가 편집 규칙을 어김(사용자에게 이유를 알림) */
  | { ok: false; stage: 'reference' | 'result'; errors: string[] };

type DraftOption = { label: string; position: number | null; isDeleted: boolean };
type AddChange = Extract<EditChange, { kind: 'question.add' }>;
type DraftQuestion = {
  /** 스냅샷 번호. 새로 추가한 문항은 null */
  position: number | null;
  type: QuestionType;
  title: string;
  required: boolean;
  options: DraftOption[];
  isDeleted: boolean;
  /** 새 문항의 diff. 최종 위치(to)는 이동까지 끝난 뒤에 채운다 */
  addChange?: AddChange;
};
type Draft = { questions: DraftQuestion[]; meta: MetaPatch | null; changes: EditChange[]; warnings: string[] };

export const isStructuralOperation = (operation: EditOperation) => operation.op !== 'meta.update';

type QuestionOperation = Exclude<EditOperation, { op: 'meta.update' | 'question.add' }>;
/** 스냅샷의 문항을 번호로 가리키는 동작 */
const targetsQuestion = (operation: EditOperation): operation is QuestionOperation =>
  operation.op !== 'meta.update' && operation.op !== 'question.add';

/* ───────────────────────── 1. 참조와 충돌 검사 ───────────────────────── */

function checkReferences(snapshot: EditSnapshot, operations: readonly EditOperation[]): string[] {
  const errors: string[] = [];
  const count = snapshot.questions.length;
  const findQuestion = (position: number) => snapshot.questions.find((q) => q.position === position);
  const changeTypes = operations.flatMap((op) => (op.op === 'question.changeType' ? [op] : []));
  const becomesChoice = (position: number) => changeTypes.some((op) => op.question === position && isChoiceQuestion(op.to));

  for (const op of operations) {
    if (op.op === 'question.add') errors.push(...checkQuestionAdd(op));
    if (!targetsQuestion(op)) continue;
    const question = findQuestion(op.question);
    if (!question) {
      errors.push(`${op.question}번 문항이 없습니다. 이 설문의 문항은 ${count}개입니다.`);
      continue;
    }
    if (op.op === 'option.update' || op.op === 'option.delete') {
      if (question.options.length === 0) {
        errors.push(`${op.question}번 문항(${question.type})에는 보기가 없습니다.`);
      } else if (!question.options.some((o) => o.position === op.option)) {
        errors.push(`${op.question}번 문항의 보기는 ${question.options.length}개입니다. ${op.option}번을 받았습니다.`);
      }
    }
    if (op.op === 'option.add' && !isChoiceQuestion(question.type) && !becomesChoice(op.question)) {
      errors.push(`${op.question}번 문항(${question.type})은 선택형이 아니라 보기를 추가할 수 없습니다.`);
    }
    if (op.op === 'question.changeType') errors.push(...checkChangeType(question.type, op));
  }

  const deletedQuestions = new Set(operations.flatMap((op) => (op.op === 'question.delete' ? [op.question] : [])));
  const deletedOptions = new Set(operations.flatMap((op) => (op.op === 'option.delete' ? [`${op.question}:${op.option}`] : [])));
  for (const op of operations) {
    if (!targetsQuestion(op) || op.op === 'question.delete') continue;
    if (deletedQuestions.has(op.question)) {
      errors.push(`${op.question}번 문항을 삭제하면서 같은 문항을 수정할 수 없습니다.`);
    } else if (op.op === 'option.update' && deletedOptions.has(`${op.question}:${op.option}`)) {
      errors.push(`${op.question}번 문항의 ${op.option}번 보기를 삭제하면서 수정할 수 없습니다.`);
    }
  }

  for (const op of changeTypes) {
    if (changeTypes.filter((other) => other.question === op.question).length > 1) {
      errors.push(`${op.question}번 문항의 유형 변경이 두 번 있습니다.`);
    }
    const touchesOptions = operations.some((other) => targetsQuestion(other) && other.op.startsWith('option.') && other.question === op.question);
    if (!isChoiceQuestion(op.to) && touchesOptions) {
      errors.push(`${op.question}번 문항을 ${op.to}(으)로 바꾸면 보기가 없어지므로 보기를 함께 수정할 수 없습니다.`);
    }
  }

  const moves = operations.flatMap((op) => (op.op === 'question.move' ? [op] : []));
  const adds = operations.flatMap((op) => (op.op === 'question.add' ? [op] : []));
  const placedAdds = adds.filter((op) => op.to !== undefined);
  if (moves.length > 1) errors.push('문항 이동은 한 번에 하나만 할 수 있습니다.');
  // 최종 위치를 정하는 동작이 둘이면 서로의 위치를 밀어 어느 쪽 to 가 맞는지 모호해진다
  else if (moves.length + placedAdds.length > 1) errors.push('문항 이동과 위치를 정한 문항 추가는 합쳐서 한 번에 하나만 할 수 있습니다.');
  const remaining = count - deletedQuestions.size + adds.length;
  const basis = adds.length > 0 ? '삭제·추가를 반영하면' : '삭제를 반영하면';
  const [move] = moves;
  if (move && move.to > remaining) errors.push(`문항을 ${move.to}번 위치로 옮길 수 없습니다. ${basis} 문항은 ${remaining}개입니다.`);
  for (const op of placedAdds) {
    if (op.to !== undefined && op.to > remaining) errors.push(`문항을 ${op.to}번 위치에 추가할 수 없습니다. ${basis} 문항은 ${remaining}개입니다.`);
  }
  return [...new Set(errors)];
}

/** 새 문항의 유형·보기 (ASSISTANT_DESIGN 3.4 의 "척도·주관식 → 선택형"과 같은 규칙) */
function checkQuestionAdd(op: Extract<EditOperation, { op: 'question.add' }>): string[] {
  const options = op.options ?? [];
  if (!isChoiceQuestion(op.type)) {
    return options.length > 0 ? [`${op.type} 문항에는 보기를 넣을 수 없습니다. options 를 빼세요.`] : [];
  }
  return options.length < OPTIONS_MIN
    ? [`${op.type} 문항 「${op.title}」을 추가하려면 보기 문구가 ${OPTIONS_MIN}개 이상 필요합니다. 사용자가 보기를 적지 않았다면 intent 를 "clarify"로 하세요.`]
    : [];
}

/** 유형 변경 표 (ASSISTANT_DESIGN 3.4) */
function checkChangeType(from: QuestionType, op: Extract<EditOperation, { op: 'question.changeType' }>): string[] {
  const options = op.options ?? [];
  if (from === op.to) return [`${op.question}번 문항은 이미 ${from} 유형입니다.`];
  if (!isChoiceQuestion(op.to)) {
    return options.length > 0 ? [`${op.to} 문항에는 보기를 넣을 수 없습니다. options 를 빼세요.`] : [];
  }
  if (isChoiceQuestion(from)) {
    return options.length > 0
      ? [`${op.question}번 문항은 이미 선택형이라 유형만 바뀌고 보기는 그대로입니다. 보기를 바꾸려면 option 동작을 쓰세요.`]
      : [];
  }
  return options.length < OPTIONS_MIN
    ? [`${op.question}번 문항을 ${op.to}(으)로 바꾸려면 보기 문구가 ${OPTIONS_MIN}개 이상 필요합니다. 사용자가 보기를 적지 않았다면 intent 를 "clarify"로 하세요.`]
    : [];
}

/* ───────────────────────── 2. 동작별 처리 ───────────────────────── */

/**
 * 적용 순서: 수정 → 보기 수정·추가 → 삭제 → 문항 추가(맨 뒤 → 위치 지정) → 이동.
 * 위치를 정한 추가와 이동의 to 는 삭제·추가를 모두 반영한 결과 목록의 위치라 맨 마지막에 둔다.
 * 같은 단계 안에서는 계획의 순서를 지킨다(Array.sort 는 안정 정렬) — 맨 뒤 추가가 여러 개면 적힌 순서대로 붙는다.
 */
function phase(op: EditOperation): number {
  switch (op.op) {
    case 'meta.update':
    case 'question.update':
      return 0;
    case 'question.changeType':
      return 1;
    case 'option.update':
    case 'option.add':
      return 2;
    case 'option.delete':
      return 3;
    case 'question.delete':
      return 4;
    case 'question.add':
      return op.to === undefined ? 5 : 6;
    case 'question.move':
      return 7;
    default:
      return op satisfies never;
  }
}

function mustFind(draft: Draft, position: number): DraftQuestion {
  const question = draft.questions.find((q) => q.position === position);
  // checkReferences 를 통과했으므로 여기 오면 구현 오류다
  if (!question) throw new Error(`${position}번 문항을 찾지 못했습니다`);
  return question;
}

function mustFindOption(question: DraftQuestion, position: number): DraftOption {
  const option = question.options.find((o) => o.position === position);
  if (!option) throw new Error(`${question.position}번 문항의 ${position}번 보기를 찾지 못했습니다`);
  return option;
}

function applyMetaUpdate(draft: Draft, snapshot: EditSnapshot, op: Extract<EditOperation, { op: 'meta.update' }>) {
  draft.meta = { ...draft.meta, ...(op.title !== undefined ? { title: op.title } : {}), ...(op.description !== undefined ? { description: op.description } : {}) };
  if (op.title !== undefined && op.title !== snapshot.title) draft.changes.push({ kind: 'meta.title', before: snapshot.title, after: op.title });
  if (op.description !== undefined && op.description !== snapshot.description) {
    draft.changes.push({ kind: 'meta.description', before: snapshot.description, after: op.description });
  }
}

function applyQuestionUpdate(draft: Draft, op: Extract<EditOperation, { op: 'question.update' }>) {
  const question = mustFind(draft, op.question);
  if (op.title !== undefined && op.title !== question.title) {
    draft.changes.push({ kind: 'question.title', question: op.question, before: question.title, after: op.title });
    question.title = op.title;
  }
  if (op.required !== undefined && op.required !== question.required) {
    draft.changes.push({ kind: 'question.required', question: op.question, title: question.title, before: question.required, after: op.required });
    question.required = op.required;
  }
}

function applyQuestionChangeType(draft: Draft, op: Extract<EditOperation, { op: 'question.changeType' }>) {
  const question = mustFind(draft, op.question);
  const removedOptions = isChoiceQuestion(op.to) ? [] : question.options.map((o) => o.label);
  const addedOptions = isChoiceQuestion(question.type) ? [] : (op.options ?? []);
  draft.changes.push({ kind: 'question.type', question: op.question, title: question.title, before: question.type, after: op.to, removedOptions, addedOptions });
  if (removedOptions.length > 0) draft.warnings.push(`${op.question}번 문항의 보기 ${removedOptions.length}개가 삭제됩니다.`);
  if (removedOptions.length > 0) question.options = [];
  if (addedOptions.length > 0) question.options = addedOptions.map((label) => ({ label, position: null, isDeleted: false }));
  question.type = op.to;
}

function applyOptionUpdate(draft: Draft, op: Extract<EditOperation, { op: 'option.update' }>) {
  const option = mustFindOption(mustFind(draft, op.question), op.option);
  if (op.label === option.label) return;
  draft.changes.push({ kind: 'option.update', question: op.question, option: op.option, before: option.label, after: op.label });
  option.label = op.label;
}

function applyOptionAdd(draft: Draft, op: Extract<EditOperation, { op: 'option.add' }>) {
  mustFind(draft, op.question).options.push({ label: op.label, position: null, isDeleted: false });
  draft.changes.push({ kind: 'option.add', question: op.question, label: op.label });
}

function applyOptionDelete(draft: Draft, op: Extract<EditOperation, { op: 'option.delete' }>) {
  const option = mustFindOption(mustFind(draft, op.question), op.option);
  if (option.isDeleted) return;
  option.isDeleted = true;
  draft.changes.push({ kind: 'option.delete', question: op.question, option: op.option, label: option.label });
}

function applyQuestionDelete(draft: Draft, op: Extract<EditOperation, { op: 'question.delete' }>) {
  const question = mustFind(draft, op.question);
  if (question.isDeleted) return;
  question.isDeleted = true;
  draft.changes.push({ kind: 'question.delete', question: op.question, title: question.title });
}

function applyQuestionAdd(draft: Draft, op: Extract<EditOperation, { op: 'question.add' }>) {
  const options = isChoiceQuestion(op.type) ? (op.options ?? []) : [];
  const addChange: AddChange = { kind: 'question.add', to: 1, type: op.type, title: op.title, required: op.required ?? true, options };
  const question: DraftQuestion = {
    position: null,
    type: op.type,
    title: op.title,
    required: addChange.required,
    options: options.map((label) => ({ label, position: null, isDeleted: false })),
    isDeleted: false,
    addChange,
  };
  const remaining = draft.questions.filter((q) => !q.isDeleted);
  remaining.splice(op.to === undefined ? remaining.length : op.to - 1, 0, question);
  draft.questions = [...remaining, ...draft.questions.filter((q) => q.isDeleted)];
  draft.changes.push(addChange);
}

function applyQuestionMove(draft: Draft, op: Extract<EditOperation, { op: 'question.move' }>) {
  const question = mustFind(draft, op.question);
  const remaining = draft.questions.filter((q) => !q.isDeleted && q !== question);
  remaining.splice(op.to - 1, 0, question);
  const before = draft.questions.filter((q) => !q.isDeleted).indexOf(question) + 1;
  // 삭제된 문항은 결과에서 빠지므로 뒤에 붙여 두기만 한다
  draft.questions = [...remaining, ...draft.questions.filter((q) => q.isDeleted)];
  if (before !== op.to) draft.changes.push({ kind: 'question.move', question: op.question, title: question.title, to: op.to });
}

function applyOperation(draft: Draft, snapshot: EditSnapshot, op: EditOperation): void {
  switch (op.op) {
    case 'meta.update':
      return applyMetaUpdate(draft, snapshot, op);
    case 'question.update':
      return applyQuestionUpdate(draft, op);
    case 'question.changeType':
      return applyQuestionChangeType(draft, op);
    case 'option.update':
      return applyOptionUpdate(draft, op);
    case 'option.add':
      return applyOptionAdd(draft, op);
    case 'option.delete':
      return applyOptionDelete(draft, op);
    case 'question.delete':
      return applyQuestionDelete(draft, op);
    case 'question.add':
      return applyQuestionAdd(draft, op);
    case 'question.move':
      return applyQuestionMove(draft, op);
    default:
      return op satisfies never;
  }
}

/* ───────────────────────── 3. 결과 검증 ───────────────────────── */

function toInput(question: DraftQuestion): QuestionInput {
  const base = { title: question.title, required: question.required };
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice':
      return { type: question.type, ...base, options: question.options.filter((o) => !o.isDeleted).map((o) => ({ label: o.label })) };
    case 'text':
    case 'scale':
      return { type: question.type, ...base };
    default:
      return question.type satisfies never;
  }
}

export function applyEditPlan(snapshot: EditSnapshot, operations: readonly EditOperation[]): EditPlanResult {
  const referenceErrors = checkReferences(snapshot, operations);
  if (referenceErrors.length > 0) return { ok: false, stage: 'reference', errors: referenceErrors };

  const draft: Draft = {
    questions: snapshot.questions.map((q) => ({
      position: q.position,
      type: q.type,
      title: q.title,
      required: q.required,
      options: q.options.map((o) => ({ label: o.label, position: o.position, isDeleted: false })),
      isDeleted: false,
    })),
    meta: null,
    changes: [],
    warnings: [],
  };
  const ordered = [...operations].sort((a, b) => phase(a) - phase(b));
  for (const op of ordered) applyOperation(draft, snapshot, op);

  const errors: string[] = [];
  const remaining = draft.questions.filter((q) => !q.isDeleted);
  for (const [index, question] of remaining.entries()) {
    if (question.addChange) question.addChange.to = index + 1;
  }
  let questions: QuestionInput[] | null = null;
  if (operations.some(isStructuralOperation)) {
    const parsed = surveyStructureSchema.safeParse({ questions: remaining.map(toInput) });
    if (parsed.success) {
      questions = parsed.data.questions;
    } else {
      for (const issue of parsed.error.issues) {
        const [, index] = issue.path;
        const question = typeof index === 'number' ? remaining[index] : undefined;
        if (!question) errors.push(issue.message);
        else errors.push(`${question.position === null ? `추가할 문항 「${question.title}」` : `${question.position}번 문항`}: ${issue.message}`);
      }
    }
  }
  if (draft.meta) {
    const parsed = surveyMetaUpdateSchema.safeParse(draft.meta);
    if (!parsed.success) errors.push(...parsed.error.issues.map((i) => i.message));
  }
  if (errors.length === 0 && draft.changes.length === 0) errors.push('요청한 내용이 지금 설문과 같아서 바뀌는 것이 없습니다.');
  if (errors.length > 0) return { ok: false, stage: 'result', errors: [...new Set(errors)] };

  return { ok: true, meta: draft.meta, questions, changes: draft.changes, warnings: draft.warnings };
}
