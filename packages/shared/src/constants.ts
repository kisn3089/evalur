// 값은 docs/SPEC.md 1장이 기준이다.

/** 척도형 문항 범위. DB CHECK 제약과 sp_survey_stats 의 generate_series 범위와 같아야 한다. */
export const SCALE_MIN = 1;
export const SCALE_MAX = 5;

export const SURVEY_TITLE_MAX = 200;
export const SURVEY_DESCRIPTION_MAX = 2000;
export const QUESTION_TITLE_MAX = 300;
export const OPTION_LABEL_MAX = 200;
/** 선택형 문항의 보기 수 범위 */
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 20;
/** 설문당 문항 수 상한 */
export const QUESTIONS_MAX = 50;
/** 주관식 응답 길이 상한 */
export const TEXT_ANSWER_MAX_LENGTH = 2000;
/** 목록 API 가 받는 페이지 크기 상한 */
export const PAGE_SIZE_MAX = 100;
/** 주관식 원문 기본 페이지 크기 (최대 PAGE_SIZE_MAX) */
export const TEXT_ANSWERS_PAGE_SIZE = 20;
/** 설문 목록(관리자·응답자) 기본 페이지 크기 */
export const SURVEY_LIST_PAGE_SIZE = 20;

/** 설정이 없을 때의 LLM Provider 우선순위 (Claude 우선) */
export const DEFAULT_LLM_PROVIDER_ORDER = ['claude', 'openai'] as const;

/** JWT 를 담는 httpOnly 인증 쿠키 이름 (api 가 발급, web 은 유무만 확인하고 서버 컴포넌트 fetch 시 그대로 전달) */
export const AUTH_COOKIE_NAME = 'evalur_token';

/** 편집 어시스턴트 (docs/ASSISTANT_DESIGN.md) — 메시지(턴) 하나의 글자 수 상한 */
export const ASSISTANT_MESSAGE_MAX = 1000;
/** 요청에 함께 보내는 최근 대화 턴 수 */
export const ASSISTANT_HISTORY_MAX = 6;
/** 편집 계획 하나의 동작 수 상한 */
export const ASSISTANT_MAX_OPERATIONS = 10;
