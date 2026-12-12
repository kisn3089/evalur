import {
  type AdminSurveyDetail,
  isChoiceQuestion,
  QUESTION_TYPES,
  OPTIONS_MIN,
  type QuestionInput,
  type QuestionType,
  type SurveyCreateInput,
  type SurveyStructureInput,
} from '@survey/shared';

/**
 * 설문 편집기 상태. 화면 로직 없이 순수 함수로만 다룬다(단위 테스트 대상).
 * key 는 React 목록 key 용 클라이언트 식별자다. 서버로 보내는 순서는 배열 순서 = position.
 */
export type DraftOption = { key: string; label: string };
export type DraftQuestion = {
  key: string;
  type: QuestionType;
  title: string;
  required: boolean;
  options: DraftOption[];
};

export type EditorState = {
  meta: { title: string; description: string };
  questions: DraftQuestion[];
  /** 메타(PATCH)와 구조(PUT)를 따로 저장하므로 바뀐 쪽을 따로 기록한다 */
  dirty: { meta: boolean; structure: boolean };
  /** 순수 함수로 key 를 만들기 위한 카운터 */
  nextKey: number;
};

export type EditorAction =
  | { type: 'meta/set'; field: 'title' | 'description'; value: string }
  | { type: 'question/add'; questionType: QuestionType }
  | { type: 'question/remove'; key: string }
  | { type: 'question/move'; key: string; direction: -1 | 1 }
  | { type: 'question/set'; key: string; patch: Partial<Pick<DraftQuestion, 'title' | 'required'>> }
  | { type: 'question/changeType'; key: string; questionType: QuestionType }
  | { type: 'option/add'; questionKey: string }
  | { type: 'option/remove'; questionKey: string; optionKey: string }
  | { type: 'option/set'; questionKey: string; optionKey: string; label: string }
  | { type: 'saved'; state: EditorState };

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: '단일 선택',
  multiple_choice: '다중 선택',
  text: '주관식',
  scale: '척도 (1~5)',
};

export const isQuestionType = (v: unknown): v is QuestionType => QUESTION_TYPES.some((t) => t === v);

/** Selector 옵션 */
export const QUESTION_TYPE_OPTIONS = QUESTION_TYPES.map((t) => ({ value: t, label: QUESTION_TYPE_LABELS[t] }));

const emptyOptions = (startKey: number): { options: DraftOption[]; nextKey: number } => {
  const options = Array.from({ length: OPTIONS_MIN }, (_, i) => ({ key: `k${startKey + i}`, label: '' }));
  return { options, nextKey: startKey + OPTIONS_MIN };
};

/** 새 설문: 단일 선택 문항 1개로 시작 */
export function createInitialState(): EditorState {
  const { options, nextKey } = emptyOptions(1);
  return {
    meta: { title: '', description: '' },
    questions: [{ key: 'k0', type: 'single_choice', title: '', required: true, options }],
    dirty: { meta: false, structure: false },
    nextKey,
  };
}

/** 서버 상세 → 편집기 상태 (저장 직후에도 이 함수로 다시 맞춘다) */
export function stateFromDetail(detail: AdminSurveyDetail): EditorState {
  let n = 0;
  const key = () => `k${n++}`;
  const questions = detail.questions.map((q) => ({
    key: key(),
    type: q.type,
    title: q.title,
    required: q.required,
    options: q.options.map((o) => ({ key: key(), label: o.label })),
  }));
  return {
    meta: { title: detail.title, description: detail.description },
    questions,
    dirty: { meta: false, structure: false },
    nextKey: n,
  };
}

const mapQuestion = (state: EditorState, key: string, fn: (q: DraftQuestion) => DraftQuestion): EditorState => ({
  ...state,
  questions: state.questions.map((q) => (q.key === key ? fn(q) : q)),
  dirty: { ...state.dirty, structure: true },
});

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'meta/set':
      return { ...state, meta: { ...state.meta, [action.field]: action.value }, dirty: { ...state.dirty, meta: true } };

    case 'question/add': {
      const key = `k${state.nextKey}`;
      const choice = isChoiceQuestion(action.questionType) ? emptyOptions(state.nextKey + 1) : null;
      const question: DraftQuestion = {
        key,
        type: action.questionType,
        title: '',
        required: true,
        options: choice?.options ?? [],
      };
      return {
        ...state,
        questions: [...state.questions, question],
        dirty: { ...state.dirty, structure: true },
        nextKey: choice?.nextKey ?? state.nextKey + 1,
      };
    }

    case 'question/remove':
      return {
        ...state,
        questions: state.questions.filter((q) => q.key !== action.key),
        dirty: { ...state.dirty, structure: true },
      };

    case 'question/move': {
      const from = state.questions.findIndex((q) => q.key === action.key);
      const to = from + action.direction;
      if (from < 0 || to < 0 || to >= state.questions.length) return state;
      const questions = [...state.questions];
      const [moved] = questions.splice(from, 1);
      if (!moved) return state;
      questions.splice(to, 0, moved);
      return { ...state, questions, dirty: { ...state.dirty, structure: true } };
    }

    case 'question/set':
      return mapQuestion(state, action.key, (q) => ({ ...q, ...action.patch }));

    case 'question/changeType': {
      const target = state.questions.find((q) => q.key === action.key);
      if (!target || target.type === action.questionType) return state;
      const toChoice = isChoiceQuestion(action.questionType);
      // 선택형끼리는 보기를 유지, 비선택형으로 바꾸면 보기 삭제, 비선택형 → 선택형은 빈 보기 2개
      if (toChoice && isChoiceQuestion(target.type)) {
        return mapQuestion(state, action.key, (q) => ({ ...q, type: action.questionType }));
      }
      if (!toChoice) {
        return mapQuestion(state, action.key, (q) => ({ ...q, type: action.questionType, options: [] }));
      }
      const { options, nextKey } = emptyOptions(state.nextKey);
      return { ...mapQuestion(state, action.key, (q) => ({ ...q, type: action.questionType, options })), nextKey };
    }

    case 'option/add': {
      const key = `k${state.nextKey}`;
      return {
        ...mapQuestion(state, action.questionKey, (q) => ({ ...q, options: [...q.options, { key, label: '' }] })),
        nextKey: state.nextKey + 1,
      };
    }

    case 'option/remove':
      return mapQuestion(state, action.questionKey, (q) => ({
        ...q,
        options: q.options.filter((o) => o.key !== action.optionKey),
      }));

    case 'option/set':
      return mapQuestion(state, action.questionKey, (q) => ({
        ...q,
        options: q.options.map((o) => (o.key === action.optionKey ? { ...o, label: action.label } : o)),
      }));

    case 'saved':
      return action.state;
  }
}

/** 편집기 문항 → API 입력 (선택형만 options 를 보낸다) */
function toQuestionInput(q: DraftQuestion): QuestionInput {
  const base = { title: q.title, required: q.required };
  switch (q.type) {
    case 'single_choice':
    case 'multiple_choice':
      return { type: q.type, ...base, options: q.options.map((o) => ({ label: o.label })) };
    case 'text':
    case 'scale':
      return { type: q.type, ...base };
  }
}

export const toStructureRequest = (state: EditorState): SurveyStructureInput => ({
  questions: state.questions.map(toQuestionInput),
});

export const toCreateRequest = (state: EditorState): SurveyCreateInput => ({
  title: state.meta.title,
  description: state.meta.description,
  ...toStructureRequest(state),
});

export const isDirty = (state: EditorState) => state.dirty.meta || state.dirty.structure;
