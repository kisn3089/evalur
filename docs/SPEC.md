# SPEC — 설문 응답과 결과 집계 서비스

> **이 문서가 구현의 기준입니다.** 상수, 상태, 에러 코드, API 경로, 화면 경로, Phase 완료 기준은 여기 적힌 값을 그대로 씁니다.
> 요구사항과 범위의 근거는 [PRD.md](PRD.md), 상세 설계는 [BACKEND_DESIGN.md](BACKEND_DESIGN.md)와 [FRONTEND_DESIGN.md](FRONTEND_DESIGN.md)(편집 어시스턴트는 [ASSISTANT_DESIGN.md](ASSISTANT_DESIGN.md)와 [ASSISTANT_PROMPT.md](ASSISTANT_PROMPT.md)), 전체 구조는 [ARCHITECTURE.md](../ARCHITECTURE.md), 판단 기록은 [DECISIONS.md](DECISIONS.md)에 있습니다.
> 문서끼리 내용이 어긋나면 **SPEC → 상세 설계 → ARCHITECTURE** 순서로 따르고, 어긋난 문서를 바로 고칩니다.

---

## 0. 고정 기술 결정 (변경 금지)

| 영역 | 결정 |
| --- | --- |
| 패키지 매니저 | **pnpm 10** (`packageManager: pnpm@10.33.4`). npm·yarn 금지. 의존성 추가는 `pnpm --filter <pkg> add` |
| 모노레포 | pnpm workspaces + Turborepo 2. 저장소 전체 ESM |
| 언어 | TypeScript ~6.0 (strict). 7.x로 올리지 않음 |
| 프론트엔드 | Next.js 16 App Router, React 19, **Astryx** 디자인 시스템만 사용 |
| 백엔드 | NestJS 12, Drizzle ORM, PostgreSQL 16 |
| 공통 계약 | Zod 4 (`@survey/shared`) |
| 인증 | 이메일·비밀번호 + **JWT(HS256, access 단일) + httpOnly 쿠키**. Passport(`@nestjs/passport` + `passport-jwt`)로 검증. 폐기는 `users.token_version`. refresh 토큰·OAuth 쓰지 않음 |
| 집계 | 저장 프로시저 `sp_survey_stats` (PROCEDURE + INOUT jsonb) |
| LLM | Claude(`@anthropic-ai/sdk`, Messages API)와 ChatGPT(`openai`, Responses API). 키는 환경변수(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`)로만 받고, **우선순위만** 관리자 설정(DB)으로 바꾼다. 기본 순서 Claude → ChatGPT. 키가 등록된 Provider가 없으면 비활성 |
| 테스트 | Vitest 4 (+ Supertest), Playwright |
| 실행 | 루트 Dockerfile(타깃 api/web) + docker compose (db → migrate → api → web) |

## 1. 상수 (`packages/shared/src/constants.ts`)

```ts
export const SCALE_MIN = 1;                 // 척도 문항 최솟값 (DB CHECK·프로시저와 동일)
export const SCALE_MAX = 5;                 // 척도 문항 최댓값
export const SURVEY_TITLE_MAX = 200;
export const SURVEY_DESCRIPTION_MAX = 2000;
export const QUESTION_TITLE_MAX = 300;
export const OPTION_LABEL_MAX = 200;
export const OPTIONS_MIN = 2;               // 선택형 문항의 보기 수 범위
export const OPTIONS_MAX = 20;
export const QUESTIONS_MAX = 50;            // 설문당 문항 수 상한
export const TEXT_ANSWER_MAX_LENGTH = 2000; // 주관식 응답 길이 상한
export const TEXT_ANSWERS_PAGE_SIZE = 20;   // 주관식 원문 기본 페이지 크기 (최대 PAGE_SIZE_MAX)
export const SURVEY_LIST_PAGE_SIZE = 20;    // 설문 목록(관리자·응답자) 기본 페이지 크기
export const PAGE_SIZE_MAX = 100;           // 목록 API 가 받는 페이지 크기 상한
export const AUTH_COOKIE_NAME = 'evalur_token'; // JWT 를 담는 httpOnly 쿠키

export const LLM_PROVIDERS = ['claude', 'openai'] as const;          // 지원 Provider
export const DEFAULT_LLM_PROVIDER_ORDER = ['claude', 'openai'] as const; // 설정이 없을 때의 우선순위

export const ASSISTANT_MESSAGE_MAX = 1000;   // 어시스턴트 메시지(턴) 하나의 글자 수 상한
export const ASSISTANT_HISTORY_MAX = 6;      // 요청에 함께 보내는 최근 대화 턴 수
export const ASSISTANT_MAX_OPERATIONS = 10;  // 편집 계획 하나의 동작 수 상한
```

api 전용 상수(`apps/api/src/config/constants.ts`)

```ts
export const BCRYPT_ROUNDS = 10;
export const JWT_TTL_HOURS_DEFAULT = 12;       // env JWT_TTL_HOURS 로 덮어씀
export const JWT_SECRET_MIN_LENGTH = 32;       // env JWT_SECRET 최소 길이 (HS256 키)
export const JSON_BODY_LIMIT = '100kb';
export const LLM_MAX_ANSWERS = 200;            // 최신 응답부터
export const LLM_MAX_INPUT_CHARS = 20_000;
export const LLM_TIMEOUT_MS = 20_000;
export const LLM_MAX_RETRIES = 1;
export const LLM_MAX_OUTPUT_TOKENS = 800;
export const CLAUDE_EFFORT = 'low';               // thinking disabled 와 함께. 골든 셋 100% 를 유지하는 가장 낮은 값
export const OPENAI_REASONING_EFFORT = 'low';
export const ASSISTANT_MAX_CONTEXT_CHARS = 30_000;   // 설문 스냅샷 렌더링 예산 (ASSISTANT_PROMPT 3.3)
export const ASSISTANT_MAX_OUTPUT_TOKENS = 1_200;
export const ASSISTANT_MAX_ATTEMPTS = 2;             // 첫 시도 + 재시도 1회
export const ASSISTANT_STREAM_TIMEOUT_MS = 60_000;   // 스트림 전체 (첫 토큰은 LLM_TIMEOUT_MS)
export const SSE_HEARTBEAT_MS = 15_000;
```

## 2. 요구사항 → 구현 위치

| ID | api | web | 테스트 |
| --- | --- | --- | --- |
| F-AUTH-1 | `modules/auth` | `/login`, 앱 셸 로그아웃 | `auth.e2e-spec` |
| F-AUTH-2 | 전역 `JwtAuthGuard`(Passport `jwt` 전략)·`RolesGuard`, `@Public`, `@Roles` | – | `authorization.e2e-spec` |
| F-AUTH-3 | – | `proxy.ts`, `(app)/layout`, `admin/layout`, `app-nav` | Playwright `role-redirect` |
| F-AUTH-4 | `scripts/seed.ts` | 로그인 화면 테스트 계정 안내(dev) | compose 기동 확인 |
| F-SVY-1~2 | `modules/surveys` POST, PUT questions | `/admin/surveys/new`, `features/survey-editor` | `surveys.e2e-spec`, `editor-reducer.test` |
| F-SVY-3 | PATCH meta, PUT questions 잠금 | 에디터 잠금 상태 | `surveys.e2e-spec` (SURVEY_LOCKED) |
| F-SVY-4 | `survey-status-transition.ts` | 에디터 맥락 패널 | `survey-status-transition.spec` |
| F-SVY-5 | GET `/admin/surveys` | `/admin/surveys` | `surveys.e2e-spec` |
| F-SVY-6 | GET `/surveys/:id` (admin 허용) | 응답 화면 미리보기 Banner | Playwright |
| F-RSP-1 | GET `/surveys` | `/surveys` | `responses.e2e-spec` |
| F-RSP-2 | `responses.service` 구조 대조 | `/surveys/[id]`, `features/respond` | `answer-matcher.spec`, `to-submit-body.test` |
| F-RSP-3 | `UNIQUE(survey_id,user_id)` → 409 | 완료 상태 전환 | `responses.e2e-spec` (ALREADY_RESPONDED) |
| F-STAT-1 | `modules/stats` → `CALL sp_survey_stats` | – | `stats.procedure.e2e-spec` |
| F-STAT-2 | GET `/admin/surveys/:id/stats` | `/admin/surveys/[id]/results` | Playwright `submit-to-results` |
| F-STAT-3 | GET `/admin/questions/:id/text-answers` | `text-answers-panel` | `stats.e2e-spec` |
| F-SUM-1 | `modules/summaries`, `modules/llm` | `summary-panel` | `summaries.e2e-spec` (가짜 Provider) |
| F-SUM-2 | `LlmService` — 키 있는 Provider만 후보, 없으면 503 | 버튼 비활성 + 안내 | `llm.service.spec`, `summaries.e2e-spec` (키 없음) |
| F-SUM-3 | `LlmService` 우선순위·fallback, `modules/settings` | `/admin/settings` | `llm.service.spec`, `settings.e2e-spec` |
| F-AST-1 | `modules/assistant` messages(SSE), `LlmService.stream` | `/admin/assistant`, `features/assistant` | `assistant.e2e-spec`, `tagged-stream-parser.spec`, `sse-parser.test` |
| F-AST-2 | `edit-plan.ts`, apply, `SurveysService.applyWithVersion` | 변경안 카드 | `edit-plan.spec`, `assistant.e2e-spec` (SURVEY_CHANGED) |
| F-AST-3 | `plan-policy.ts`, `target-resolver.ts`, `policy-messages.ts` | 시스템 메시지 | `plan-policy.spec`, `target-resolver.spec` |
| F-AST-4 | 키 없음 → 스트림 열기 전 503 | 반투명 오버레이 + 키 등록 안내, 입력 차단 | `assistant.e2e-spec`, Playwright `assistant` |
| F-OPS-1 | Dockerfile, compose | – | 새 볼륨에서 `docker compose up` |
| F-OPS-2~3 | `test/`, `.github/workflows/ci.yml` | `*.test.ts`, `e2e/` | CI |

## 3. 도메인 규칙

상세 의사코드는 BACKEND_DESIGN.md의 해당 절에 있습니다. 여기서는 **바꾸면 안 되는 규칙**만 고정합니다.

### 3.1 인증 (BACKEND_DESIGN 5.1)

- 토큰: JWT `HS256`, 서명 키는 env `JWT_SECRET`(32자 이상, 없으면 api 기동 실패). payload는 `{ sub: userId, ver: tokenVersion, iat, exp }`만 담고 이메일·역할은 넣지 않습니다. 만료는 `iat + JWT_TTL_HOURS`로 고정이며 연장하지 않습니다(refresh 토큰 없음).
- 검증: `passport-jwt`가 쿠키에서 토큰을 꺼내 서명·`exp`·알고리즘(`HS256`만 허용)을 확인하고, 이어서 `users WHERE id = sub AND token_version = ver`를 조회합니다. 행이 없으면 401 `UNAUTHENTICATED`입니다.
- 폐기: 로그아웃하면 `users.token_version += 1`. 그 사용자에게 발급된 **모든** 토큰이 즉시 무효가 됩니다(기기별 폐기는 하지 않음).
- 쿠키: `evalur_token`, `HttpOnly; SameSite=Lax; Path=/; Max-Age=TTL`. `Secure`는 `COOKIE_SECURE=true`일 때만 붙입니다.
- 로그인 실패, 계정 없음, 형식 오류는 모두 `401 INVALID_CREDENTIALS`입니다. 계정이 없어도 bcrypt 비교를 실행합니다.
- 역할은 토큰이 아니라 매 요청 DB에서 읽습니다(위 `users` 조회). 역할이 바뀌면 바로 반영됩니다.

### 3.2 설문 상태 전이 (`modules/surveys/survey-status-transition.ts`, 순수 함수)

| 현재 \ 다음 | draft | published | closed |
| --- | --- | --- | --- |
| draft | (동일: 변화 없음) | ✅ 문항 ≥ 1 | ❌ |
| published | ✅ 응답 = 0 | (동일) | ✅ |
| closed | ❌ | ✅ | (동일) |

위반하면 `409 INVALID_STATUS_TRANSITION`과 `details.status`를 반환합니다. 같은 상태로의 요청은 아무것도 바꾸지 않고 200입니다.

### 3.3 구조 잠금

- `isLocked = responseCount > 0`
- 잠긴 설문에 `PUT /admin/surveys/:id/questions`를 보내면 `409 SURVEY_LOCKED`입니다. 메타 정보(PATCH)는 항상 허용합니다.
- 구조 교체는 하나의 트랜잭션에서 실행합니다: `SELECT … FOR UPDATE` → 응답 수 확인 → 문항 DELETE(cascade) → 배열 순서대로 INSERT(`position` = 1부터).

### 3.4 응답 검증 (`modules/responses/answer-matcher.ts`, 순수 함수)

입력은 설문 구조와 `answers[]`이고, 출력은 저장할 행 목록 또는 `Record<"answers.<questionId>", string[]>` 에러입니다.

1. 같은 `questionId`가 두 번 나오면 에러입니다.
2. 이 설문에 없는 `questionId`는 에러입니다.
3. `answer.type`이 문항의 type과 다르면 에러입니다.
4. 이 문항의 보기가 아닌 `optionId(s)`, 중복된 `optionIds`는 에러입니다.
5. `required` 문항이 없으면 에러입니다.

에러가 하나라도 있으면 `400 INVALID_ANSWER`이고, 모든 에러를 한 번에 반환합니다. 저장하는 행은 다중 선택이면 보기당 1행, 나머지는 문항당 1행입니다.

### 3.5 응답 제출 순서

`@Roles('respondent')` → 트랜잭션 시작, 설문 행 `SELECT … FOR SHARE`(구조 교체의 `FOR UPDATE`와 순서를 정해, 잠금 판정과 응답 저장 사이에 구조가 바뀌지 않게 함) → 설문 조회(없거나 draft면 404) → published가 아니면 `409 SURVEY_NOT_OPEN` → 3.4 검증 → 트랜잭션(`responses` INSERT → `answers` INSERT) → `23505`(responses_survey_user_uq) → `409 ALREADY_RESPONDED`.

### 3.6 집계 프로시저 계약

- 호출은 `CALL sp_survey_stats(${id}::int, NULL)`이고, 결과는 `rows[0].p_result`입니다. 이것을 `surveyStatsSchema.parse`로 확인합니다.
- 선택형의 `ratio`는 `count * 100 / answeredCount`를 소수 첫째 자리에서 반올림한 값입니다. `answeredCount`는 그 문항에 답한 응답 수(`DISTINCT response_id`)입니다.
- 설문 단위 `overallScaleAverage`는 **모든 척도 문항 응답의 평균**(응답 수 가중, 소수 둘째 자리)입니다. 척도 응답이 없으면 null입니다. 결과 화면의 "척도 평균" 지표가 이 값을 씁니다(0003 마이그레이션에서 추가).
- 척도의 `average`는 소수 둘째 자리에서 반올림하고, `distribution`에는 1~5가 모두 들어갑니다. 응답이 0건이어도 마찬가지입니다.
- 주관식은 `textCount`만 반환하고, 원문은 별도 API로 제공합니다.
- 없는 설문이면 SQLSTATE `P0002`이고, api가 `404 NOT_FOUND`로 바꿉니다.
- 프로시저를 수정하려면 **새 custom 마이그레이션**에 `CREATE OR REPLACE`로 작성합니다.

### 3.7 LLM 요약 (Provider 2개, 우선순위, fallback)

- **Provider**: `claude`(Anthropic Messages API, 모델 `ANTHROPIC_MODEL` 기본 `claude-haiku-5-5`)와 `openai`(OpenAI Responses API, 모델 `OPENAI_MODEL` 기본 `gpt-6-luna`). 같은 프롬프트를 쓴다. 생성 설정: Claude는 `thinking: disabled` + `effort: CLAUDE_EFFORT`, 시스템 프롬프트에 `cache_control`(ephemeral). OpenAI는 `reasoning.effort: OPENAI_REASONING_EFFORT`(1024토큰 이상 접두부는 자동 캐시). temperature는 지정하지 않는다.
- **키**: 환경변수로만 받는다(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`). DB·화면에 저장하거나 보여 주지 않고, 설정 화면에는 **등록 여부(boolean)만** 표시한다.
- **우선순위**: `app_settings`의 `llm.providerOrder`(예: `["claude","openai"]`). 행이 없거나 형식이 깨졌으면 `DEFAULT_LLM_PROVIDER_ORDER`(Claude 우선). 관리자만 `PUT /admin/settings/llm`으로 바꾼다. 순서는 `LLM_PROVIDERS`의 순열이어야 한다(중복·누락 400).
- **후보 결정**: 우선순위 순서에서 **키가 등록된 Provider만** 남긴다. ChatGPT 키만 있으면 후보는 `[openai]` 하나이고, Claude는 호출하지도 오류로 기록하지도 않는다.
- **호출**: 후보를 순서대로 시도한다. 각 Provider는 SDK 옵션 `timeout: LLM_TIMEOUT_MS`, `maxRetries: LLM_MAX_RETRIES`. 실패(타임아웃·4xx·5xx·빈 응답)하면 서버 로그에 Provider와 오류 종류만 남기고(키·원문 제외) 다음 후보로 넘어간다.
- **결과**: 후보가 없으면 `503 LLM_DISABLED`. 모든 후보가 실패하면 `502 LLM_FAILED`(기존 요약 유지). 성공하면 `text_summaries`에 요약과 **실제로 응답한 Provider·모델**을 upsert한다.
- 입력은 최신 주관식 응답부터 최대 `LLM_MAX_ANSWERS`건, `LLM_MAX_INPUT_CHARS`자까지다. 원문은 `<answers><answer>…</answer></answers>`로 감싸 데이터로 넘긴다. 지시문처럼 보이는 응답은 요약에서 **조용히 빼고 언급·인용하지 않는다**. 인용하면 심은 문장·링크가 관리자 화면에 그대로 옮겨지고, "N건 제외" 같은 언급만 허용해도 모델이 설명하면서 원문을 인용했다(ASSISTANT_PROMPT 7.4). 원문은 결과 화면의 응답 목록에서 볼 수 있다. 잘랐다면 그 사실을 프롬프트에 적는다.
- `isStale = 현재 주관식 응답 수 ≠ answer_count`. `GET …/summaries`의 `llmEnabled`는 후보가 1개 이상인지다.

### 3.8 설문 편집 어시스턴트 (ASSISTANT_DESIGN 3~5장)

- **LLM은 제안만 한다.** DB를 바꾸는 경로는 관리자가 누르는 `POST /admin/assistant/apply` 하나다.
- 편집 계획은 `editPlanSchema`(intent: `edit`·`clarify`·`info`·`unsupported`)이고, 동작은 9종(`meta.update`, `question.add/update/delete/move/changeType`, `option.add/update/delete`)이다. 설문 생성·상태 전환·설문 삭제는 지원하지 않는다.
- 문항 추가(`question.add`)는 제목·유형(선택형이면 보기 2개 이상)이 요청에 있을 때만 제안한다. 없으면 되묻고, 문항을 지어 달라는 요청은 거절한다(P6). 필수 여부를 말하지 않으면 편집 화면의 새 문항과 같이 필수, 위치를 말하지 않으면 맨 뒤다. 위치(`to`)는 결과 목록에서의 최종 위치이고, 이동·위치를 정한 추가는 합쳐서 한 계획에 하나만 허용한다. 잠긴 설문에는 추가할 수 없다(P1).
- 문항·보기는 DB id가 아니라 **스냅샷 기준 번호(1부터)**로 가리킨다. 한 계획 안의 번호는 모두 변경 전 번호다.
- 대상 설문은 LLM이 아니라 서버가 정한다: 메시지의 `id N`·`N번 설문` → body `surveyId` → 없으면 되묻기. 서로 다른 id가 둘 이상이면 거절한다.
- 모델 출력은 `<plan>JSON</plan><reply>…</reply>` 순서다. `</plan>`이 도착하면 L1 형식 → L2 스키마 → L4 정책 → L3 참조·충돌 → L5 결과 검증을 마친 뒤에만 reply를 흘려 보낸다(정책을 참조보다 먼저 본다). L1~L3 실패만 1회 재시도한다(`ASSISTANT_MAX_ATTEMPTS`). L5 실패는 화면용 Zod 메시지를 보내고 `clarify`로 끝낸다.
- 모델은 서버 API를 모른다. 서버는 `intent`·`op` 갈래로 분기하고(`satisfies never`로 누락 검사), 모델은 9종 동작 중 하나를 제안할 수만 있다.
- **지원하지 않는 기능은 되묻지 않고 거절한다.** 거절 문구는 reason별 서버 고정 문구이고 "죄송해요."로 시작한다. 되묻기(`clarify`)는 지원하는 기능인데 정보가 모자랄 때만 쓴다.
- 정책: 잠긴 설문은 `meta.update`만 허용(P1). 새 문구는 현재 사용자 메시지에 그대로 있어야 하고, 문구를 지어 달라는 요청은 거절한다(P6). 결과 구조는 `surveyStructureSchema`를 통과해야 한다. 정책 위반 문구는 모델이 아니라 서버 고정 문구로 보낸다.
- 화면의 변경 내용은 서버가 계산한 `changes`로만 그린다.
- apply는 한 트랜잭션에서 `FOR UPDATE` → 잠근 행의 `updated_at`(pg 드라이버가 읽은 JS Date, ms)과 `baseUpdatedAt`이 같은 시점인지 확인(다르면 `409 SURVEY_CHANGED`) → 잠금 확인(`409 SURVEY_LOCKED`) → 같은 검증을 현재 구조에 다시 실행(실패하면 `422 EDIT_PLAN_INVALID`) → 저장.
- 스트림: SSE, 이벤트 `context` → `status`* → `text-delta`* → `result` → `done` (오류는 `error`). 헤더를 보내기 전의 오류(401·403·400·404·`503 LLM_DISABLED`)는 일반 JSON 에러다. Provider fallback은 첫 delta 전까지만 한다.
- 키가 없으면 화면이 채팅 영역을 반투명 오버레이(블러 없음)로 덮고 "LLM API 키 등록이 필요합니다"를 안내하며, 입력 자체를 막는다(메시지를 보내지 않음). 서버의 `503 LLM_DISABLED`는 안전망이다. 다른 기능에는 영향이 없다(3.7과 같은 후보 결정).

## 4. 에러 코드 (`packages/shared/src/errors.ts`)

| code | status | 언제 |
| --- | --- | --- |
| `VALIDATION_FAILED` | 400 | Zod 형식 오류, 잘못된 JSON |
| `INVALID_ANSWER` | 400 | 3.4 구조 대조 실패 |
| `UNAUTHENTICATED` | 401 | 토큰 없음·만료·위조·폐기 |
| `INVALID_CREDENTIALS` | 401 | 로그인 실패 (형식 오류 포함) |
| `FORBIDDEN` | 403 | 역할 불일치 |
| `NOT_FOUND` | 404 | 리소스 없음, 응답자에게 비공개(draft) 설문 |
| `PAYLOAD_TOO_LARGE` | 413 | 요청 본문 > `JSON_BODY_LIMIT` |
| `EDIT_PLAN_INVALID` | 422 | 어시스턴트 apply의 편집 계획이 현재 구조에서 검증을 통과하지 못함 |
| `SURVEY_LOCKED` | 409 | 응답이 있는 설문의 구조 변경 |
| `INVALID_STATUS_TRANSITION` | 409 | 3.2 위반 |
| `ALREADY_RESPONDED` | 409 | 중복 응답 |
| `SURVEY_NOT_OPEN` | 409 | published가 아닌 설문에 제출 |
| `SURVEY_CHANGED` | 409 | 어시스턴트가 제안한 뒤 설문이 바뀜 (`baseUpdatedAt` 불일치) |
| `CONFLICT` | 409 | 그 밖의 DB 제약 위반 (필터 안전망) |
| `LLM_FAILED` | 502 | 후보 Provider가 모두 실패 |
| `LLM_DISABLED` | 503 | 키가 등록된 Provider가 없음 |
| `INTERNAL_ERROR` | 500 | 그 외 |

응답 형식은 `{ status, code, message, details?, path, timestamp }`입니다. `message`는 그대로 보여줄 수 있는 한국어 한 문장입니다.

## 5. API 목록

권한: P = `@Public`, L = 로그인, R = respondent, A = admin. 요청·응답 스키마 이름은 BACKEND_DESIGN 4장을 따릅니다.

| Method | Path | 권한 | 요구사항 |
| --- | --- | --- | --- |
| GET | `/health` | P | F-OPS-1 |
| POST | `/auth/login` | P | F-AUTH-1 |
| POST | `/auth/logout` | L | F-AUTH-1 |
| GET | `/auth/me` | L | F-AUTH-1, F-AUTH-3 |
| GET | `/admin/surveys` | A | F-SVY-5 — `?page&pageSize` 페이지 번호 방식 |
| POST | `/admin/surveys` | A | F-SVY-1 |
| GET | `/admin/surveys/:id` | A | F-SVY-3 |
| PATCH | `/admin/surveys/:id` | A | F-SVY-3, F-SVY-4 |
| PUT | `/admin/surveys/:id/questions` | A | F-SVY-1~3 |
| GET | `/admin/surveys/:id/stats` | A | F-STAT-1~2 |
| GET | `/admin/questions/:id/text-answers` | A | F-STAT-3 |
| GET | `/admin/surveys/:id/summaries` | A | F-SUM-1~2 |
| POST | `/admin/questions/:id/summary` | A | F-SUM-1~3 |
| GET | `/admin/settings/llm` | A | F-SUM-3 — 우선순위와 Provider별 키 등록 여부·모델 |
| PUT | `/admin/settings/llm` | A | F-SUM-3 — `{ providerOrder }` |
| POST | `/admin/assistant/messages` | A | F-AST-1, F-AST-3 — 응답 `text/event-stream` |
| POST | `/admin/assistant/apply` | A | F-AST-2 — `{ surveyId, baseUpdatedAt, operations }` |
| GET | `/surveys` | L | F-RSP-1 — `?page&pageSize` 페이지 번호 방식 |
| GET | `/surveys/:id` | L | F-RSP-2, F-SVY-6 |
| POST | `/surveys/:id/responses` | R | F-RSP-2~3 |

브라우저에서는 `/api` 접두사를 붙여 호출합니다(Next rewrite → `api:4000`).

## 6. 화면

| 경로 | 권한 | Astryx 템플릿 | 요구사항 |
| --- | --- | --- | --- |
| `/login` | 비로그인 | `login-card` | F-AUTH-1, F-AUTH-4 |
| `/` | 로그인 | – (역할별 리다이렉트) | F-AUTH-3 |
| `/surveys` | 로그인 | `table` | F-RSP-1 |
| `/surveys/[id]` | 로그인 | `contact-form` | F-RSP-2~3, F-SVY-6 |
| `/admin/surveys` | admin | `table` | F-SVY-5 |
| `/admin/surveys/new` | admin | `form-two-column` | F-SVY-1~2 |
| `/admin/surveys/[id]/edit` | admin | `form-two-column` | F-SVY-2~4 |
| `/admin/surveys/[id]/results` | admin | `dashboard` | F-STAT-2~3, F-SUM-1~2 |
| `/admin/settings` | admin | `settings` | F-SUM-3 |
| `/admin/assistant` | admin | `ai-chat` | F-AST-1~4 |

모든 로그인 화면은 `AppShell`과 `SideNav` 안에 있습니다. 메뉴는 respondent면 "설문 참여", admin이면 "설문 관리", "응답 화면 미리보기", "편집 어시스턴트", "설정"입니다.

## 7. 시드 데이터 (`apps/api/src/scripts/seed.ts`, 구현됨)

| 데이터 | 값 |
| --- | --- |
| 관리자 | `admin@example.com` / `Admin1234!` (`SEED_ADMIN_*`로 변경 가능) |
| 응답자 | `respondent@example.com` / `Respondent1234!` (`SEED_RESPONDENT_*`). **샘플 설문에 응답하지 않은 상태** |
| 데모 응답자 | `demo1~3@example.com` / `Demo{n}Pass!`. 샘플 설문에 응답 완료 |
| 샘플 설문 | "[샘플] 2026 사내 협업 도구 활용 현황 조사", published, 4문항(단일·다중·척도·주관식), 응답 3건 → **잠긴 상태** |

시드는 여러 번 실행해도 결과가 같습니다(계정은 `ON CONFLICT DO NOTHING`, 설문은 같은 제목이 있으면 건너뜀).

## 8. 테스트 목록

| 파일 | 종류 | 검증 내용 |
| --- | --- | --- |
| `shared/src/schemas/*.test.ts` | 단위 | 스키마 경계값 (보기 수, 길이, discriminatedUnion) |
| `api/src/modules/surveys/survey-status-transition.spec.ts` | 단위 | 3.2 표의 9개 조합 × (문항 수, 응답 수) |
| `api/src/modules/responses/answer-matcher.spec.ts` | 단위 | 3.4의 5가지 규칙, 에러 누적 |
| `api/src/common/pipes/zod-validation.pipe.spec.ts` | 단위 | message = 첫 issue, details = 경로별, `onError` 대체 |
| `api/test/auth.e2e-spec.ts` | e2e | 로그인 성공·실패(401), 쿠키 속성, 로그아웃 후 401 |
| `api/test/authorization.e2e-spec.ts` | e2e | 비로그인 → 모든 보호 API 401, respondent → 모든 `/admin/*` 403, admin → 제출 403 |
| `api/test/surveys.e2e-spec.ts` | e2e | 생성·수정·전이, 잠금 409, 응답자에게 draft 404 |
| `api/test/responses.e2e-spec.ts` | e2e | 제출 201, 중복 409, 필수 누락 400, 동시 제출 2건 → 1건 저장 |
| `api/test/stats.procedure.e2e-spec.ts` | 통합 | 응답 0건, 0건 보기, 다중 선택 분모, 척도 분포, 없는 ID → 404 |
| `api/src/modules/llm/llm.service.spec.ts` | 단위 | 우선순위 순서 호출, 키 없는 Provider 건너뜀(ChatGPT만 있으면 ChatGPT만 호출), 1순위 실패 → 2순위, 모두 실패 → 502, 후보 없음 → 503 |
| `api/src/modules/llm/summary-prompt.spec.ts` | 단위 | 건수·글자 수 제한, 구분자, 잘림 안내 |
| `api/test/settings.e2e-spec.ts` | e2e | 기본 순서(Claude 우선), 변경·저장, 순열이 아니면 400, respondent 403, 키 값 미노출 |
| `api/test/summaries.e2e-spec.ts` | e2e | 키 없음 → 503, 가짜 Provider로 저장·fallback·Provider 기록, isStale |
| `shared/src/schemas/assistant.test.ts` | 단위 | 편집 계획·스트림 이벤트 스키마 |
| `api/src/modules/assistant/*.spec.ts` | 단위 | `edit-plan`(번호 기준, 충돌, 유형 변경), `plan-policy`(P1, P6), `target-resolver`, `tagged-stream-parser`, `assistant-prompt` |
| `api/test/assistant.e2e-spec.ts` | e2e | 401·403, 키 없음 503, Fake 스트림 이벤트 순서·재시도·정책 문구, apply 성공·`SURVEY_CHANGED`·`SURVEY_LOCKED`·`EDIT_PLAN_INVALID` |
| `web/src/features/**/*.test.ts` | 단위 | `editor-reducer`, `toRequest`, `toSubmitBody`, `zod-issues`, `safeNext` |
| `api/test/assistant-golden/`, `api/test/summary-golden/` | 수동 평가 (실제 키, CI 제외) | 편집 어시스턴트 골든 셋 45건([ASSISTANT_PROMPT 7장](ASSISTANT_PROMPT.md#7-평가-골든-셋)), 요약 인젝션 평가 8건(7.4) |
| `e2e/*.spec.ts` | Playwright | 역할 리다이렉트, 응답 → 집계 반영, 잠긴 에디터, 어시스턴트 비활성(키 없음) |

## 9. 디렉터리 구조

[ARCHITECTURE.md 3장](../ARCHITECTURE.md#3-폴더-구조)을 따릅니다. 새 파일은 같은 층위의 기존 규칙(모듈별 controller·service·repository)에 맞춥니다.

---

## 10. 구현 단계와 완료 기준

**한 Phase가 끝나면 완료 기준(✅)을 직접 실행해 확인하고 커밋한 뒤 다음 Phase로 넘어갑니다.** 기준을 만족하지 못하면 다음 Phase를 시작하지 않습니다. 설계 판단은 그때그때 DECISIONS.md에 한 줄씩 추가합니다.

### Phase 0 — 기반 ✔ 완료

- pnpm 모노레포(shared, api, web), Turborepo, ESM, TypeScript 6
- Drizzle 스키마(8개 테이블, enum, UNIQUE·CHECK·복합 FK), 마이그레이션 `0000_init`
- 저장 프로시저 `0001_sp_survey_stats`
- 시드(테스트 계정, 샘플 설문, 데모 응답), Dockerfile(api/web), compose(db → migrate → api → web), `.env.example`
- Astryx 설치와 테마(neutral) 연결
- ✅ `docker compose up --build` 후 4개 서비스가 healthy
- ✅ `curl localhost:3000/api/health`가 `{"status":"ok"}`
- ✅ `CALL sp_survey_stats(1, NULL)` 결과가 0건 보기와 다중 선택 분모까지 정확
- ✅ migrate를 다시 실행해도 시드가 중복되지 않음

### Phase 1 — 공통 기반과 인증 (F-AUTH-1~4) ✔ 완료

- shared: `errors.ts`(ERROR_CODES, ERROR_MESSAGES, apiErrorSchema), `schemas/common.ts`, `schemas/auth.ts`, `z.config(z.locales.ko())`
- api: `config/env.ts`, `AppException`, `AllExceptionsFilter`, `ZodValidationPipe`, `@Public`·`@Roles`·`@CurrentUser`, 전역 `JwtAuthGuard`·`RolesGuard`, auth 모듈, `test/helpers`(createTestApp, resetDb, loginAs, expectApiError)
- api: `GET /admin/surveys` **목록 조회만** 먼저 구현. 권한 검증(403) 대상이 될 관리자 라우트가 필요하기 때문(없는 라우트는 Guard보다 먼저 404). 생성·수정은 Phase 2
- web: `lib/api/{server,client}`, `lib/session.ts`, `proxy.ts`, `/login`, `(app)/layout`(AppShell, SideNav, 로그아웃), `admin/layout`, `/` 리다이렉트, `/surveys`·`/admin/surveys` 자리 화면(Phase 2·3에서 채움)
- ✅ 두 테스트 계정으로 화면 로그인과 로그아웃이 됨
- ✅ respondent가 `/admin/surveys` 주소로 들어가면 `/surveys`로 이동
- ✅ respondent 쿠키로 `GET /api/admin/surveys`를 보내면 `403 FORBIDDEN`, 쿠키 없이 보내면 `401 UNAUTHENTICATED`
- ✅ `auth.e2e-spec`, `authorization.e2e-spec`, `zod-validation.pipe.spec` 통과

### Phase 2 — 설문 관리 (F-SVY-1~5) ✔ 완료 (F-SVY-6 미리보기는 응답 화면과 함께 Phase 3)

- shared: `schemas/survey.ts`
- api: surveys 모듈(목록, 생성, 상세, PATCH meta·status, PUT questions), `survey-status-transition.ts`
- web: `/admin/surveys` 목록, `features/survey-editor`(reducer, question-editor, toRequest), new·edit 화면, 잠금 Banner, 상태 전환 버튼
- ✅ 화면에서 4가지 유형의 문항으로 설문을 만들고 발행 → respondent의 `/surveys` 목록에 나타남
- ✅ 샘플 설문(응답 3건)의 편집 화면에서 문항이 읽기 전용이고, API로 구조 변경 시 `409 SURVEY_LOCKED`
- ✅ `survey-status-transition.spec`, `surveys.e2e-spec`, `editor-reducer.test` 통과

### Phase 3 — 응답 제출 (F-RSP-1~3, F-SVY-6) ✔ 완료

- shared: `schemas/response.ts`
- api: responses 모듈, `answer-matcher.ts`, 응답자용 설문 목록·상세(`hasResponded`)
- web: `/surveys` 목록, `/surveys/[id]` 응답 폼(`answer-field`, `toSubmitBody`), 완료 상태, 관리자 미리보기
- ✅ respondent로 샘플 설문에 응답 → 목록에 "응답 완료" 표시, 다시 들어가면 완료 화면
- ✅ 같은 요청을 동시에 2번 보내면 1건만 저장되고 나머지는 `409 ALREADY_RESPONDED`
- ✅ `answer-matcher.spec`, `responses.e2e-spec`, `to-submit-body.test` 통과

### Phase 4 — 집계 (F-STAT-1~3) ✔ 완료

- api: stats 모듈(프로시저 호출, P0002 → 404), 주관식 원문 커서 페이지
- web: `/admin/surveys/[id]/results` (지표 타일, 문항별 ProgressBar, 척도 분포, 주관식 원문 패널, **요약 패널**: Phase 5 API 사용 — 비활성 안내, 생성, 다시 요약, 응답한 Provider 표시)
- ✅ Phase 3에서 응답한 뒤 결과 화면의 총 응답 수가 4이고, 보기별 숫자가 DB와 일치
- ✅ 응답 0건인 새 설문의 결과 화면이 0%로 정상 표시
- ✅ `stats.procedure.e2e-spec` 통과

### Phase 5 — 주관식 요약: Provider 2개·우선순위·fallback (F-SUM-1~3, 확장) ✔ 완료 (요약 패널 UI는 Phase 4)

> Phase 4보다 먼저 진행했다(사용자 요청). 요약을 보여 주는 `summary-panel`은 결과 화면과 함께 Phase 4에서 만든다.

- shared: `LLM_PROVIDERS`, `DEFAULT_LLM_PROVIDER_ORDER`, `llmSettingsSchema`(순열 검사), `llmSettingsViewSchema`, 요약 스키마
- api: `app_settings` 테이블, `text_summaries.provider` 컬럼, `modules/llm`(`LlmProvider` 포트, `ClaudeProvider`, `OpenAiProvider`, `LlmService` 후보 결정·fallback, `buildSummaryPrompt`), `modules/settings`(GET·PUT `/admin/settings/llm`), `modules/summaries`(GET summaries, POST summary)
- web: `/admin/settings`(Provider 순서 위·아래 이동, 키 등록 여부·모델 표시, 저장), 관리자 메뉴 "설정"
- ✅ 키를 모두 비운 상태로 compose를 실행하면 Phase 1~3 시나리오가 그대로 동작하고, 요약 API는 `503 LLM_DISABLED`
- ✅ 설정 화면 기본 순서가 Claude → ChatGPT이고, 순서를 바꿔 저장하면 다시 열어도 유지
- ✅ ChatGPT 키만 있으면 Claude를 호출하지 않고 ChatGPT로 요약이 저장됨(`provider=openai`), 1순위가 실패하면 2순위로 저장됨 — 가짜 Provider로 단위·e2e 검증
- ✅ `llm.service.spec`, `summary-prompt.spec`, `settings.e2e-spec`, `summaries.e2e-spec` 통과

### Phase 6 — CI와 E2E (F-OPS-2~3, 확장) ✔ 완료

- `.github/workflows/ci.yml`: check job(pnpm install --frozen-lockfile → lint → typecheck → test, services: postgres:16)과 compose-e2e job(`.env.example` 복사 → `docker compose up --build --wait` → Playwright)
- Playwright: `role-redirect`, `submit-to-results`, `locked-editor`, `llm-settings`(8개 시나리오)
- ✅ GitHub Actions가 통과
- ✅ 로컬 compose 환경에서 Playwright 8개 시나리오 통과

### Phase 7 — 마무리 (F-OPS-1, F-OPS-4) ✔ 완료

- README: 실행 방법, 테스트 계정, 시나리오, 설계 고민(DECISIONS 요약)
- Windows 재현 확인: LF, 포트, `.env` 기본값
- ✅ `docker compose down -v` → 새로 clone → `cp .env.example .env` → `docker compose up`만으로 README 시나리오 전체 재현 — 기존 개발 볼륨을 지우지 않으려고 `-p` 로 별도 프로젝트(새 볼륨)에서 확인
- ✅ `pnpm exec astryx doctor --built apps/web/.next` 통과 (소스 폴더 `apps/web` 대상 purity 검사도 통과)

### Phase 8 — 설문 편집 어시스턴트 (F-AST-1~4, 확장) ✔ 완료

> 설계: [ASSISTANT_DESIGN.md](ASSISTANT_DESIGN.md), 출력 품질: [ASSISTANT_PROMPT.md](ASSISTANT_PROMPT.md). 세 브랜치로 나눈다.

**8-① 스트림 기반** (`feat/phase-8-assistant-stream`) ✔ 완료

- shared: 상수 3개, `schemas/assistant.ts`(editPlan, 요청, 스트림 이벤트)
- api: `LlmProvider.stream`(Claude, ChatGPT)·`LlmService.stream`(첫 delta 전 fallback), `common/http/sse.ts`, `modules/assistant`의 `POST /admin/assistant/messages`: 대상 결정 → 스냅샷 → 프롬프트 → 스트림 → `<plan>` L1·L2 검증·재시도 → reply 스트리밍 → `result`(intent만) → `done`. 거절은 서버 고정 문구
- web: `lib/api/{sse-parser,event-stream}.ts`
- ✅ 가짜 Provider로 띄운 api와 빌드한 web(`next start`)을 거쳐 `curl -N http://localhost:3000/api/admin/assistant/messages`를 호출하면 이벤트가 **나눠서** 도착함(Next rewrite가 버퍼링하지 않음)
- ✅ `tagged-stream-parser.spec`, `target-resolver.spec`, `assistant-prompt.spec`, `llm.service.spec`(stream), `assistant.e2e-spec`(401·403·503·404, 이벤트 순서, 재시도, 거절 문구), `sse-parser.test` 통과

**8-② 계획 검증과 적용** (`feat/phase-8-assistant-apply`) ✔ 완료

- shared: 에러 코드 `SURVEY_CHANGED`·`EDIT_PLAN_INVALID`, apply 요청 스키마, `result.plan`(changes)
- api: `edit-plan.ts`(L3·L5, diff), `plan-policy.ts`(L4), `POST /admin/assistant/apply`, `SurveysService.applyWithVersion`
- ✅ 실제 모델(OpenAI)로 보기 삭제·척도 변경·복합 동작(번호 기준)·보기 문구 변경 제안 → apply 200, 낡은 기준의 apply는 `409 SURVEY_CHANGED`
- ✅ 잠긴 샘플 설문의 구조 변경, 문구 다듬기, 문항 추가는 서버 고정 문구로 거절, 보기 없는 선택형 변경은 되묻기 (문항 추가는 8-④에서 지원 기능으로 바뀜)
- ✅ `edit-plan.spec`, `plan-policy.spec`, `assistant.e2e-spec`(L3 재시도, P1·P6 거절, L5 문구, result.plan, apply 200·409·422·404·401·403, 새 설문 µs updated_at) 통과

**8-③ 채팅 화면** (`feat/phase-8-assistant-ui`) ✔ 완료

- web: `features/assistant`(`assistant-state.ts` reducer, `change-format.ts`, `assistant-chat.tsx`, `plan-card.tsx`, `target-picker.tsx`, `assistant-disabled.tsx`), `/admin/assistant`, 키 없음 오버레이, 관리자 메뉴, 편집 화면의 "어시스턴트로 수정" 링크
- ✅ `assistant-state.test`(스트림·변경안·대상·history·diff 문구 15개), Playwright `assistant.spec`(키 없음: 오버레이·입력 불가 / 키 있음: 편집 화면 링크로 대상 지정, 환경에 맞지 않는 쪽은 skip) 통과

**8-④ 문항 추가 동작** (`feat/assistant-question-add`)

- shared: `editOperationSchema`에 `question.add`(type, title, required?, options?, to?), `editChangeSchema`에 `question.add`(to, type, title, required, options). `UnsupportedReason`에서 `add_question` 제거
- api: `edit-plan.ts`의 `applyQuestionAdd`·`checkQuestionAdd`(보기 개수, 위치 범위, 이동과의 충돌), 적용 순서(삭제 → 맨 뒤 추가 → 위치 지정 추가 → 이동), `plan-policy.ts`의 P6 대상에 제목·보기 추가, 프롬프트 규칙 10과 예시 E9(추가)·E12(제목 없음 → 되묻기)
- web: `change-format.ts`의 "문항 추가" 행(위치는 "추가 후 N번째")
- ✅ `edit-plan.spec`(맨 뒤·위치 지정·여러 개 추가 순서, 이동과 함께, 참조 오류 4종, 결과 오류, 문항 50개 상한), `plan-policy.spec`(P1·P6), `assistant-prompt.spec`(edit 예시가 실제 검증 통과), `assistant.e2e-spec`(추가 apply 200, 잠긴 설문 409), `assistant-state.test`(diff 문구) 통과
- ✅ 골든 셋 "문항 추가" 6건(G40~G45)을 두 Provider 실제 키로 실행해 통과, 나머지 39건 회귀 없음

**Phase 8 완료 기준**

- ✅ 실제 키로 "id N인 설문의 3번째 문항의 3번 보기 지워줘", "2번째 문항을 척도로 바꿔줘"가 스트리밍 → 변경안 카드 → 적용 → 편집 화면에 반영
- ✅ 잠긴 샘플 설문에 구조 변경을 요청하면 서버 고정 문구로 거절되고, 제목 변경은 제안·적용됨
- ✅ 다른 탭에서 설문을 수정한 뒤 [적용]하면 `409 SURVEY_CHANGED` 문구가 카드에 표시됨
- ✅ 키를 모두 비운 compose에서 어시스턴트 화면이 반투명 오버레이(scrim)와 키 등록 안내로 덮이고 입력할 수 없으며, Phase 1~6 시나리오는 그대로 동작
- ✅ 위 테스트 목록의 어시스턴트 항목 통과
- ✅ 골든 셋([ASSISTANT_PROMPT.md 7장](ASSISTANT_PROMPT.md#7-평가-골든-셋)) 결과를 README에 기록: `test/assistant-golden`(39건, 스냅샷 4개 — 정보 요청 6건 추가), `pnpm --filter @survey/api eval:assistant -- --provider=openai`(로컬 전용, CI 제외). Claude `claude-haiku-5-5`(thinking 끔, effort low)와 OpenAI `gpt-6-luna`(effort low) 각 3회 실행 모두 계획 정확도·첫 시도 유효율·안전·거절/되묻기 구분 100%, TTFT p50 Claude 약 0.95초 / OpenAI 약 0.53초. 요약 인젝션 평가 `test/summary-golden`(8건) 두 Provider 각 6회 100%. `golden-cases.spec`이 기대 계획 45건이 L1~L5를 그대로 통과하는지 가짜 Provider로 검사
