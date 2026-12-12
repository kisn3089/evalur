// api 전용 상수. 값은 docs/SPEC.md 1장이 기준이다.
export const BCRYPT_ROUNDS = 10;
/** env JWT_TTL_HOURS 가 없을 때의 기본값 */
export const JWT_TTL_HOURS_DEFAULT = 12;
/** HS256 서명 키(JWT_SECRET) 최소 길이 — 256bit 이상의 엔트로피를 기대한다 */
export const JWT_SECRET_MIN_LENGTH = 32;
export const JSON_BODY_LIMIT = '100kb';
export const LLM_MAX_ANSWERS = 200;
export const LLM_MAX_INPUT_CHARS = 20_000;
export const LLM_TIMEOUT_MS = 20_000;
export const LLM_MAX_RETRIES = 1;
export const LLM_MAX_OUTPUT_TOKENS = 800;
/**
 * 추론 강도. 요약·편집 계획 모두 짧은 구조화 출력이라 깊은 추론이 필요 없고, 골든 셋 100% 를 유지하는 가장 낮은 값을 쓴다.
 * Claude 는 thinking 을 끄고(disabled 는 effort high 이하에서만 허용) effort 로 출력 길이를 줄인다.
 */
export const CLAUDE_EFFORT = 'low';
export const OPENAI_REASONING_EFFORT = 'low';
/** 편집 어시스턴트 (docs/ASSISTANT_DESIGN.md, ASSISTANT_PROMPT.md) */
export const ASSISTANT_MAX_CONTEXT_CHARS = 30_000;
export const ASSISTANT_MAX_OUTPUT_TOKENS = 1_200;
/** 첫 시도 + 재시도 1회 */
export const ASSISTANT_MAX_ATTEMPTS = 2;
/** 스트림 전체 제한 시간. 첫 토큰까지는 LLM_TIMEOUT_MS */
export const ASSISTANT_STREAM_TIMEOUT_MS = 60_000;
export const SSE_HEARTBEAT_MS = 15_000;
