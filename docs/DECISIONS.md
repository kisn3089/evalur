# 설계 결정 기록

형식: **결정** — 이유 / 검토한 대안. 구현 중 새로운 결정은 해당 묶음 아래에 한 줄씩 추가합니다. README "설계하면서 고민한 점"의 원본입니다.

## 목표·범위

- **목표를 "작은 서비스를 빈틈 없이 완성하는 것"으로 설정** — 기능 자체는 단순하므로 권한·검증·프로시저·재현성의 완성도에 집중 / 대안: 기능 수를 늘림(조건 분기, 익명 응답 등). 핵심 품질보다 표면적만 넓어짐.
- **관리자는 응답 제출 불가, 미리보기만** — 관리자 응답이 집계에 섞이면 결과가 왜곡됨 / 대안: 관리자도 응답 허용 후 집계에서 제외. 집계 쿼리마다 역할 조건이 붙음.
- **응답이 있는 설문은 구조 잠금, 메타는 수정 허용** — 보기를 바꾸면 기존 응답의 의미가 깨짐 / 대안: 설문 버전 관리(테이블과 집계 복잡도 증가, PRD OUT), 자유 수정(데이터 오염).
- **설문 삭제 대신 마감(closed)** — 응답 데이터가 함께 사라지는 동작을 피함 / 대안: soft delete.
- **회원가입 제외, 시드 테스트 계정** — 핵심 흐름과 무관 / 대안: 가입 화면 추가.

## 아키텍처

- **프론트엔드는 Next.js 앱 하나, 관리자는 같은 셸의 메뉴** — "같은 서비스 안에서 메뉴로 구분"으로 충분하고, 권한 처리를 한 화면 흐름에서 보여 주기 좋음 / 대안: 관리자 사이트 분리.
- **백엔드는 NestJS로 분리, Next.js는 화면 전용** — Guard·Pipe·모듈 구조로 권한과 검증 경계가 명확함. / 대안: Next.js Route Handler·Server Action만 사용(경계가 흐려지고 권한 검사가 파일마다 흩어짐).
- **pnpm 모노레포 + `packages/shared`를 SSOT로** — Zod 스키마·에러 코드·enum을 web과 api가 공유해 계약 불일치를 컴파일 시점에 잡음 / 대안: OpenAPI 생성 코드(도구 추가), 양쪽에 수동 정의(어긋남).
- **브라우저 → web `/api/*` rewrite → api** — 같은 출처라 CORS가 없고 httpOnly 쿠키를 그대로 씀. api 포트를 외부에 열지 않음 / 대안: api 포트 공개 + CORS + credentials.
- **저장소 전체 ESM, TypeScript ~6.0** — NestJS 12가 ESM 전용이고 Nest CLI 12가 TS 6.0을 요구 / 대안: NestJS 11(CJS) 고정. 최신 스타터와 어긋남.
- **Turborepo로 태스크 의존성(`^build`) 관리** — shared를 먼저 빌드해야 api·web이 타입을 읽음 / 대안: pnpm `-r` 스크립트(순서와 캐시를 직접 관리).

## 데이터·저장 프로시저

- **PostgreSQL 16 + Drizzle ORM** — 프로시저·CHECK·복합 FK·jsonb를 모두 지원하고, Drizzle은 SQL에 가까워 프로시저·제약을 다루기 쉬움 / 대안: MS-SQL(이미지가 무겁고 Apple Silicon 개발이 불편), Prisma(raw SQL·CHECK 제약 표현이 약함).
- **집계는 `PROCEDURE` + `INOUT p_result jsonb`** — 문항 유형별로 형태가 다른 결과를 jsonb 하나로 반환 / 대안: `FUNCTION RETURNS TABLE`(열 구조가 고정돼 유형별 결과를 담기 어려움), 앱에서 집계(N+1, 전체 행 전송).
- **비율 분모는 그 문항의 응답 수(`DISTINCT response_id`)** — 선택 문항을 건너뛴 응답이 있으면 전체 응답 수 기준 비율이 실제보다 작아짐. 다중 선택은 합이 100%를 넘는 것이 정상 / 대안: 전체 응답 수 기준.
- **jsonb 안의 `count()`는 `::int` 캐스팅** — node-postgres가 bigint를 문자열로 바꿔 Zod 계약이 깨짐 / 대안: api에서 Number 변환(계약 위치가 흩어짐).
- **다중 선택은 선택한 보기마다 answers 1행** — 집계가 `GROUP BY` 하나로 끝남 / 대안: 배열 컬럼(집계에 `unnest` 필요, FK 불가).
- **DB 제약을 마지막 방어선으로** — `UNIQUE(survey_id,user_id)`, 복합 FK `(question_id, option_id)`, `CHECK num_nonnulls(...) = 1`, 척도 범위 CHECK / 대안: 앱 검증만(동시 요청과 버그에 취약).
- **복합 FK는 `ON DELETE NO ACTION`** — `RESTRICT`는 즉시 검사라 문항 삭제 시 cascade로 함께 지워지는 answers와 충돌할 수 있음. NO ACTION은 문장 종료 시점에 검사.
- **PK는 `integer GENERATED ALWAYS AS IDENTITY`** — 서비스 규모에 충분하고 JSON에서 숫자로 바로 다룸 / 대안: UUID(외부 노출 ID가 필요할 때), bigint(문자열 직렬화 필요).
- **구조 변경은 전체 교체(DELETE → INSERT)** — 잠기지 않은 설문은 응답이 0건이라 ID가 바뀌어도 잃을 것이 없음 / 대안: 문항 ID 기준 diff 적용(코드 복잡도 증가).
- **요청에 `position`을 받지 않고 배열 순서를 순서로 사용** — 중복·누락된 순번이 생길 수 없음.

## 인증·권한

- ~~DB 세션 + httpOnly 쿠키~~ → **JWT(access 단일) + httpOnly 쿠키 + Passport로 변경** — 요구에 따라 표준 JWT·Passport 구성으로 전환. 토큰은 지금처럼 httpOnly 쿠키에 담아 web 쪽 변경과 XSS 노출을 최소화 / 대안: Authorization 헤더(브라우저 JS가 토큰을 보관해야 함).
- **refresh 토큰 없이 고정 TTL(12h)** — refresh는 web의 서버 컴포넌트·proxy에 갱신 로직이 필요해 범위가 커짐 / 대안: access 15m + refresh 7d 회전.
- **폐기는 `users.token_version`(payload `ver`)** — 로그아웃하면 +1로 그 사용자의 모든 토큰을 즉시 무효화. 상태 없는 JWT의 "로그아웃해도 유효" 문제를 테이블 없이 해결 / 대안: 토큰 블랙리스트(jti 테이블·정리 작업 필요), 폐기 없음.
- **역할은 토큰에 넣지 않고 매 요청 DB에서 조회** — 역할 변경이 바로 반영되고 버전 확인과 같은 PK 조회 1회로 끝남 / 대안: payload에 role(조회 없음, 변경이 만료까지 반영 안 됨).
- **`HS256` + `JWT_SECRET` 32자 이상, 알고리즘 고정** — 서명자와 검증자가 같은 api라 대칭키로 충분. `alg` 혼동 공격 차단 / 대안: RS256(키 쌍 관리 필요).
- **응답 스키마 이름 `SessionUser`는 유지** — "현재 로그인 사용자"를 뜻하는 계약 이름이라 인증 방식과 무관하고, 바꾸면 web·api 전역 변경만 늘어남.
- **전역 Guard + `@Public()` 기본 차단** — 새 라우트에 Guard를 빠뜨려도 기본으로 막힘 / 대안: 컨트롤러별 `@UseGuards`(누락 위험).
- **응답자에게 draft 설문은 404** — 403은 설문이 있다는 사실을 드러냄.
- **로그인 입력 형식 오류도 401 `INVALID_CREDENTIALS`** — 상세 사유는 계정 추측의 단서가 됨. 형식 안내는 화면 검증이 담당.
- **bcryptjs** — 네이티브 빌드가 없어 alpine과 Windows에서 안전 / 대안: bcrypt(node-gyp), argon2(네이티브).

## API·에러

- **설문 메타(PATCH)와 구조(PUT questions) 엔드포인트 분리** — "응답이 있으면 구조만 잠금" 규칙이 API 모양에 드러남 / 대안: PUT 하나로 전체 저장(잠금 판정이 필드 비교로 복잡해짐).
- **에러 형식 `{status, code, message, details?, path, timestamp}` + 코드 카탈로그** — web은 code로 동작을 정하고 message는 그대로 보여 줌. `satisfies Record<ErrorCode, string>`로 메시지 누락을 컴파일 시점에 잡음.
- **Controller 반환 전에 shared 스키마로 parse** — 정의하지 않은 키(password_hash 등)가 실수로 나가지 않음 / 대안: 타입만 맞춤(런타임 보장 없음).
- **Zod 한국어는 내장 `z.locales.ko()` + 화면 노출 규칙만 직접 메시지** — 별도 에러 맵을 유지하지 않음.

## 프론트엔드

- **shadcn/ui·Tailwind를 함께 쓰지 않고 Astryx 하나로 유지 (Phase 2 후 재검토)** — 필요한 컴포넌트(사이드바 `AppShell`·`SideNav`, 표, 폼 입력, 배너, 토스트, 응답 폼, ProgressBar)가 모두 Astryx에 있음. 두 시스템을 섞으면 reset·CSS layer 순서를 직접 관리해야 하고, 같은 화면에 두 종류의 Button·Input이 생겨 테마·다크 모드가 두 곳으로 나뉨. shadcn은 소스 복사 방식이라 `components/ui/*`가 유지보수 대상이 되고 `astryx doctor` 검증 범위 밖. Astryx 문서도 공존을 마이그레이션 중의 임시 상태로만 다룸(shadcn Sidebar → SideNav로 교체 안내) / 대안: shadcn 우선 + Astryx 보조. Astryx에 정말 없는 컴포넌트가 생기면 그 하나만 예외로 두고 토큰(`var(--color-*)`)으로 맞춘 뒤 여기에 기록.
- **Astryx만 사용, 차트·폼·상태관리 라이브러리 없음** — 분포는 `ProgressBar`, 폼은 `useReducer + safeParse`, 서버 상태는 RSC + `router.refresh()`로 충분 / 대안: Recharts, react-hook-form, TanStack Query.
- **읽기는 RSC에서 api 직접 호출, 쓰기는 브라우저에서 `/api` 호출** — 세션 쿠키가 브라우저와 api 사이에서만 오가므로 Next 서버가 Set-Cookie를 중계하지 않아도 됨 / 대안: Server Action으로 쓰기(쿠키 중계 필요).
- **`cacheComponents` 비활성** — 모든 화면이 세션 쿠키에 의존하는 동적 화면이라 캐시 이점이 없고 Suspense 경계 요구만 늘어남.
- **로그인 `next` 파라미터는 같은 사이트 경로만 허용** — 오픈 리다이렉트 방지.

## LLM

- ~~`LlmPort` + `DisabledLlm`/`AnthropicLlm` 구현체 선택~~ → 아래 "LLM Provider 2개"로 대체.
- **LLM Provider 2개(Claude, ChatGPT) + 관리자 우선순위 + fallback (사용자 요청)** — 한 Provider의 장애·한도 초과에도 요약이 동작하게. 후보는 "설정 순서 중 키가 등록된 것"이라, ChatGPT 키만 있으면 Claude는 호출도 오류 기록도 없이 건너뜀. 실패하면 다음 후보, 전부 실패하면 502 / 대안: 단일 Provider(장애에 취약), 라우팅 게이트웨이(인프라 추가).
- **키는 환경변수, 우선순위만 DB(`app_settings`)** — 키는 비밀정보라 DB·화면에 두지 않고 등록 여부만 노출. 우선순위는 운영 중 바꿀 수 있어야 해서 관리자 설정 / 대안: 키도 화면에서 입력·암호화 저장(KMS 등 키 관리 문제가 생김), 순서도 환경변수(재시작 필요).
- **`app_settings`는 키-값(jsonb) 테이블, 값은 읽을 때 Zod로 검증·깨지면 기본값** — 설정 항목이 늘어도 마이그레이션 없이 추가. 설정이 깨져도 요약이 멈추지 않음 / 대안: Provider별 행(priority UNIQUE라 순서 교체 시 임시 충돌 처리 필요).
- **두 Provider가 같은 프롬프트(`buildSummaryPrompt`)를 씀** — fallback 결과의 형식이 같아야 화면·저장이 단순. 원문의 `< > &`를 이스케이프해 구분자 탈출을 막음.
- **요약 결과에 실제로 응답한 Provider·모델을 저장** — fallback이 일어났는지, 어떤 모델의 결과인지 화면에서 확인 가능.
- **SDK 재시도는 Provider당 `maxRetries: 1`, 그다음 fallback** — 일시적 오류는 같은 Provider에서 한 번 더, 지속 장애는 다음 Provider로.
- **OpenAI 기본 모델 `gpt-6.2-sol`** (→ Phase 8 튜닝에서 `gpt-6-luna`로 변경, 아래) — 설치한 SDK(openai 7.68)의 예시에서 가장 많이 쓰인 모델. 요금·성능 등급은 확인하지 못해 `OPENAI_MODEL`로 바꿀 수 있게 함.
- **LLM 백엔드·설정 화면을 Phase 4보다 먼저 구현 (사용자 요청)** — 요약 패널 UI는 결과 화면이 생기는 Phase 4에 포함.
- **요약은 저장하고 `isStale`로 재생성 안내** — 화면을 열 때마다 호출하면 비용과 지연이 큼 / 대안: 매번 생성.
- **주관식 원문은 구분자로 감싸고 일반 텍스트로만 렌더링** — 프롬프트 인젝션과 XSS 완화.

## 실행·운영

- **루트 Dockerfile 하나, 타깃 api/web** — deps 레이어를 공유해 빌드가 빠름 / 대안: 앱별 Dockerfile + `turbo prune`.
- **migrate를 별도 one-shot 서비스로** — `service_completed_successfully`로 api 시작 순서를 보장. 실패하면 원인이 로그 한 곳에 남음 / 대안: api 엔트리포인트에서 실행.
- **시작 스크립트는 Node, `.sh` 없음 + `.gitattributes` LF 고정** — Windows에서 CRLF로 엔트리포인트가 깨지는 문제를 원천 차단.
- **db·api 포트 비공개, 개발용은 `docker-compose.dev.yml`에서 5433** — 사용자 PC의 로컬 Postgres(5432)와 충돌 방지.
- **빌드 시점 환경변수는 `turbo.json` `env`에 선언** — Turborepo strict env가 `API_INTERNAL_URL`을 걸러 rewrite 주소가 localhost로 고정되던 문제를 실제로 겪음.
- **트랜잭션 안에서 `Promise.all` 금지** — 커넥션 1개를 공유해 pg deprecation 경고 발생(시드에서 실제로 겪음).
- **api 테스트는 `--passWithNoTests`로 시작** — Phase 0에는 api 테스트 파일이 없어 turbo가 다른 패키지 테스트까지 중단시킴. Phase 1에서 테스트가 생기면 유지해도 무해.

## Phase 1 (공통 기반·인증)

- **Nest 의존성은 생성자에 `@Inject(Token)`을 명시** — Vitest 4(Vite 8, Oxc)에서 `emitDecoratorMetadata` 지원 여부에 기대지 않기 위해. unplugin-swc 없이 Nest 12 스타터 구성 그대로 e2e가 동작 / 대안: unplugin-swc 추가.
- **`GET /admin/surveys` 목록 조회를 Phase 1로 당김** — 없는 라우트는 Guard보다 먼저 404가 나서 "respondent → 403" 완료 기준을 검증할 대상이 필요. SPEC을 먼저 고친 뒤 구현.
- **`AppException(code, { message?, details? })` — 상태 코드는 `ERROR_STATUS[code]`** — 호출부가 숫자를 쓰지 않아 코드와 상태가 어긋날 수 없음 / 대안: `(code, status, …)` 시그니처(설계 초안).
- **`/login`은 proxy에서 쿠키 유무로 판단하지 않음** — 만료된 쿠키가 있으면 `/login → / → 401 → /login` 무한 리다이렉트. 로그인 페이지 서버 컴포넌트가 `/auth/me`로 확인.
- **body-parser 오류는 `exception.cause`까지 확인** — Nest가 `BadRequestException`으로 감싸고 원본을 cause에 둠(실제로 확인). 감싼 예외의 영어 메시지(`Unexpected end of JSON input`)는 내보내지 않음.
- **목록의 개수 집계는 상관 서브쿼리 대신 GROUP BY 서브쿼리 + LEFT JOIN** — 단일 테이블 select에서 Drizzle이 `${surveys.id}`를 `"id"`로 렌더링해 서브쿼리 안쪽 테이블의 id로 해석됨(문항 4·응답 3이 1·1로 집계되던 버그). 회귀 테스트 `admin-surveys.e2e-spec` 추가.
- **e2e는 별도 DB `evalur_test`** — 개발 DB를 TRUNCATE하지 않도록. globalSetup이 없으면 생성하고 마이그레이션 적용.
- **로그인 화면의 테스트 계정 안내는 `SHOW_TEST_ACCOUNTS`(compose 기본 true)** — 처음 실행한 사람이 README를 열지 않아도 바로 로그인. 운영에서는 false.
- **폼 제출은 네이티브 `<form onSubmit>`** — Enter 키 제출과 접근성을 위해. `<div>/<span>` 금지 규칙과 무관한 의미 있는 요소.

## Phase 2 (설문 관리)

- **구조 교체·상태 변경은 설문 행 `SELECT … FOR UPDATE` 후 판정** — 잠금 판정(응답 수)과 DELETE/INSERT 사이에 응답이 끼어들지 않게 함. Phase 3 제출은 같은 행을 `FOR SHARE`로 잠가 순서를 맞춤 / 대안: 판정 후 바로 실행(경쟁 조건).
- **문항 INSERT는 한 번, RETURNING의 position으로 id 매칭 후 보기 INSERT 한 번** — 문항 수와 무관하게 쿼리 2번. RETURNING 순서에 기대지 않음.
- **상태 전이표를 서버(`ALLOWED_TRANSITIONS`)와 화면(`statusActions`)이 같은 규칙으로 표시** — 화면은 가능한 버튼만 보여 주고, 판정은 서버 순수 함수 하나. 표 9개 조합을 단위 테스트.
- **편집기 에러 경로는 배열 index 기반(`questions.2.options.0.label`)** — 서버 details와 화면 Zod 검증이 같은 경로를 써서 매핑 코드가 필요 없음 / 대안: 클라이언트 key 기반 경로(서버 응답 변환이 필요).
- **수정 모드는 바뀐 쪽만 저장(메타 PATCH → 구조 PUT)** — 잠긴 설문도 제목은 저장되고, 구조 저장이 실패하면 메타만 저장됐다는 사실을 알림.
- **상태 전환은 편집 내용과 별개로 즉시 반영** — 편집 중인 문항을 잃지 않음. 단, 저장 버튼은 바뀐 내용이 있을 때만 활성.
- **목록 표는 클라이언트 컴포넌트** — Astryx Table의 `renderCell` 함수는 서버 → 클라이언트 경계를 넘을 수 없음. 데이터 조회는 서버 컴포넌트가 하고 표만 클라이언트.
- **proxy matcher 제외 경로는 세그먼트 경계까지(`(?:/|$)`)** — `(?!login|api)`는 접두어만 비교해 `/apiary`, `/login-help`도 proxy를 건너뜀.

## Phase 3 (응답 제출)

- **제출 트랜잭션은 설문 행 `FOR SHARE`로 시작** — 구조 교체(`FOR UPDATE`)와는 순서가 정해지고, 제출끼리는 서로 막지 않음.
- **중복 응답은 미리 조회하지 않고 `responses_survey_user_uq` 위반(23505)으로 판정** — 동시 제출 2건 → 201·409 각 1건, 저장 1건을 e2e로 확인. 제약 이름까지 비교해 다른 UNIQUE 위반과 구분.
- **응답 대조(`matchAnswers`)는 문항당 원인 하나** — 잘못된 응답이 있는 필수 문항에 "필수 문항" 메시지를 겹쳐 붙이지 않음. 에러는 모두 모아 `answers.<questionId>` 경로로 한 번에 반환.
- **응답 조회(`GET /surveys`)는 surveys 모듈, 제출(`POST /surveys/:id/responses`)은 responses 모듈** — 제출 대조용 구조 조회는 responses 저장소가 직접 읽음(다른 모듈 Repository import 금지 규칙 유지).
- **closed 설문은 응답자 목록·상세에서 숨기고 제출은 409 `SURVEY_NOT_OPEN`, draft는 404** — draft는 존재 자체를 숨기고, closed는 "마감" 사유를 알림.
- **관리자 미리보기는 모든 상태를 같은 응답 화면으로 보여 주고 제출 버튼만 비활성** — 발행 전 확인용. 제출은 서버 `@Roles('respondent')`가 403으로 막음.
- **이미 응답한 설문은 폼 대신 완료 화면. 다른 탭에서 제출해 409가 와도 완료 화면으로 전환**.
- **non-null 단언(`!`)도 `as`와 같이 금지** — 시드의 `!`를 `must(value, 설명)`로 바꿔, 값이 없으면 무엇이 없는지 알리고 중단.

## Phase 4 (집계 화면)

- **집계 화면은 프로시저 결과를 가공 없이 그린다** — 비율·평균·분포는 모두 `sp_survey_stats`가 계산하고, 화면은 표시 형식(`2명 · 50.0%`)만 담당. 계산 위치가 한 곳이라 화면과 DB 숫자가 어긋나지 않음.
- **분포는 ProgressBar(차트 라이브러리 없음)** — 선택형은 `value=ratio, max=100`, 척도는 `value=count, max=answeredCount`(0건이면 1로 막대 0). 다중 선택은 합이 100%를 넘는 이유를 InfoTip으로 안내.
- **주관식 원문은 answers.id 내림차순 커서 페이지(limit+1로 다음 페이지 판단)** — 오프셋 없이 "더 보기"가 응답이 추가돼도 중복·누락 없이 이어짐. Collapsible을 처음 펼칠 때만 불러옴.
- **상세·집계·요약을 서버 컴포넌트에서 `Promise.all`로 병렬 조회** — 트랜잭션이 아닌 독립 HTTP 요청이라 병렬이 안전(트랜잭션 안 `Promise.all` 금지 규칙과 무관).
- **평균 만족도 지표 = 모든 척도 문항 응답의 가중 평균, 프로시저가 계산(0003 마이그레이션) (사용자 결정)** — 첫 척도 문항 기준에서 변경. 문항별 평균의 평균은 응답이 적은 문항이 결과를 과하게 흔들어 응답 수로 가중. 계산 위치를 DB 한 곳으로 유지하려고 화면에서 분포를 합산하지 않고 프로시저 출력에 `overallScaleAverage`를 추가 / 대안: 첫 척도 문항(척도 문항이 여러 개면 대표성 없음), 문항별 평균의 단순 평균.
- **요약 패널은 실제로 응답한 Provider·모델·기준 응답 수를 함께 표시**, 새 응답이 있으면 "새 응답 N건" Token과 "다시 요약"을 강조.
- **stacked PR은 아래 PR부터 병합하거나 위 PR의 base를 먼저 main으로 바꾼다** — #2(main)가 먼저 병합된 뒤 #3이 `feat/phase-3-responses`로 병합되어 #3의 변경이 main에 들어가지 않았음(#4로 반영). 이후 PR은 base를 main으로 두고 "선행 PR 먼저 병합"을 본문에 적는다.

## Phase 6 (CI·브라우저 E2E)

- **CI는 2개 job: 코드 검사(check)와 compose 기반 브라우저 E2E(compose-e2e)** — 두 번째 job이 README 실행 방법(`.env.example` 복사 → `docker compose up`, LLM 키 없음)을 PR마다 그대로 재현. Dockerfile·compose 회귀를 바로 잡음 / 대안: `docker compose build`만 확인(실행·healthcheck·시드 문제를 못 잡음).
- **api e2e는 GitHub Actions의 postgres service, 브라우저 E2E는 compose의 db** — api e2e는 별도 DB(`evalur_test`)를 TRUNCATE하며 쓰고, 브라우저 E2E는 시드가 있는 실제 서비스 DB를 씀.
- **Playwright는 별도 워크스페이스 패키지(`e2e/`)** — shared 스키마로 API 응답을 검증. 이미지에는 들어가지 않지만 lockfile 검사를 위해 Dockerfile deps 단계에 `e2e/package.json`만 복사.
- **브라우저 E2E는 매번 새 설문을 만들고, 공용 설정은 앞뒤로 기본값 복원** — 로컬에서 여러 번 실행하거나 수동 확인 데이터가 섞여도 결과가 같음. 잠긴 편집기 테스트만 "응답이 있는 설문 중 하나"를 찾아 씀(시드 샘플).
- **locator는 role·label 우선** — Astryx 컴포넌트가 접근성 이름을 제대로 붙이는지도 함께 검증됨(라디오·체크박스·세그먼트·TextArea 라벨).
- **Playwright는 CI에서 retries 1, 로컬 0** — CI의 일시적 지연만 흡수하고 로컬에서는 불안정한 테스트를 바로 드러냄.

## 참고 구현에서 가져온 것

- **기존에 운영하던 NestJS 백엔드에서 에러 필터·메시지 카탈로그·응답 parse·상태 전이 순수 함수·테스트 헬퍼·CI 구성을 차용** — 설계를 확정한 뒤 검토해 이 프로젝트에 맞는 것만 반영. 상세와 차용하지 않은 것은 BACKEND_DESIGN.md 9장.
- **문서 체계(PRD → SPEC → 단계별 완료 기준 → DECISIONS)는 이전 프로젝트의 하네스 방식을 따름** — 에이전트가 추측으로 채울 여지를 없애고, 각 단계의 완료를 실행으로 확인.

## Phase 7 (마무리)

- **재현 확인은 GitHub에서 새로 clone → `cp .env.example .env` → `docker compose -p <별도 이름> up --build --wait`** — compose에 `name: evalur`가 고정돼 있어 같은 이름으로 `down -v`하면 개발 DB 볼륨까지 지워짐. 프로젝트 이름만 바꾸면 빈 볼륨에서 시작하는 것과 같은 조건 / 대안: 개발 스택을 `down -v`(로컬 데이터 손실).
- **`astryx doctor`는 빌드 산출물(`.next`)과 소스 폴더(`apps/web`) 양쪽에 실행** — `.next`만으로는 JSX 사용 규칙(purity)을 검사하지 않음(doctor가 info로 안내).
- **README "설계하면서 고민한 점"은 DECISIONS 전체가 아니라 결과에 영향이 큰 결정만 요약하고 원본을 링크** — 읽는 사람이 한 화면에서 핵심을 보고, 근거가 필요하면 DECISIONS로 이동.
- **사이드바 접기·메뉴 아이콘·로고는 Astryx(`SideNav collapsible`, `SideNavItem icon`, `useSideNavCollapse`)로 구현하고 아이콘은 `components/icons.tsx`의 SVG 컴포넌트로 둠** — Astryx만으로 충분해 shadcn·아이콘 패키지를 추가하지 않음. 기본 아이콘 레지스트리에 메뉴용 아이콘이 없어 `Icon`에 넘기는 SVG 컴포넌트로 보충 / 대안: lucide-react 추가(의존성 증가).
- **계정 영역에서 역할 Token과 이름을 빼고 [아이콘 | 이메일] 한 행으로 표시. 관리자는 방패 아이콘(aria-label "관리자"), 응답자는 일반 사용자 아이콘** — 시드 이름(관리자/응답자)과 Token이 같은 말을 반복했고, 응답자는 역할을 밝힐 필요가 없음. 아이콘 열은 아래 접기 버튼(36px)과 폭을 맞춰 [아이콘 | 내용] 2열로 정렬. 권한 차단은 Guard 몫이라 표시는 편의일 뿐 / 대안: 이름이 역할과 같을 때만 Token 숨김(규칙이 불명확).
- **로고 브랜드 색 `#3B4FD8`은 `evalur-logo.tsx`의 상수로만 둠** — 테마 토큰이 아닌 로고 자산의 일부.
- **사이드바 헤더는 "Evalur" 워드마크 + 서비스 이름, 접으면 A 마크, 모바일 상단바는 워드마크만** — 좁은 폭에서 부제가 끼지 않도록 `useSideNavRenderMode`로 분기.
- **접기 버튼은 기본 chevron 대신 패널 아이콘으로 바꾸고 로그아웃 버튼 왼쪽에 둠(`collapsible.hasButton: false` + `SideNavCollapseButton`)** — chevron은 뒤로가기와 헷갈리고, 기본 위치는 버튼 하나로 한 행을 차지함.
- **로고 영역과 메뉴 사이에 `Divider`를 둠. 모바일 드로어에서는 생략** — 브랜드 영역과 메뉴 경계를 분명히 함. 드로어는 Astryx가 헤더 경계선을 이미 그려 선이 겹침.
- **graphify 지식 그래프는 `graph.json`·`GRAPH_REPORT.md`만 커밋하고 나머지(`graph.html`, `cache/`, 날짜별 백업, `.graphify_*` 상태, `cost.json`, `manifest.json`)는 `graphify-out/.gitignore`로 제외. `.claude/settings.json`의 hook도 커밋하지 않음** — 제외한 파일과 hook 명령에는 로컬 절대경로나 실행 이력이 들어 있어 다른 환경에서 의미가 없음. `graph.html`(1.4MB)은 `graph.json`에서 다시 만들 수 있는 시각화라 저장소에 둘 필요가 없음 / 대안: graphify-out 전체 커밋(4.6MB, 로컬 경로 노출).

## Phase 8 (설문 편집 어시스턴트, 설계 초안)

- **AI는 기존 설문 수정만 돕고 생성은 하지 않음 (사용자 결정)** — 설문 내용은 사내 정책·가이드·맥락에 따라 달라지는데 그 기준이 일관되지 않음. 수정 요청은 대상과 동작이 문장에 모두 드러나 결과를 자동 검증할 수 있음 / 대안: 설문 초안 생성(검증 기준 없음).
- **LLM은 편집 계획을 제안만 하고, 저장은 관리자가 [적용]으로 함** — 잘못된 해석이 DB에 바로 들어가지 않음. 승인 뒤에도 apply가 처음부터 다시 검증 / 대안: 자동 적용(되돌리기 기능이 필요해짐).
- **RAG 없이 프롬프트만 사용 (사용자 결정)** — 필요한 맥락은 id로 정확히 조회되는 설문 1개의 구조뿐이고, 색인할 정책 문서도 없음 / 대안: pgvector 검색(인프라와 비결정성만 늘어남).
- **문항·보기는 DB id가 아니라 스냅샷 기준 번호로 가리키고, 한 계획 안의 번호는 모두 변경 전 번호** — PUT questions가 DELETE 후 INSERT라 저장할 때마다 id가 바뀜. 사람이 말하는 "3번째 문항"과도 그대로 대응 / 대안: DB id(매번 바뀜), 순차 번호(삭제 뒤 밀린 번호를 모델이 계산해야 해서 오류가 잦음).
- **대상 설문은 LLM이 아니라 정규식으로 결정** — 잘못 고르면 다른 설문을 고치게 됨. "id 4", "4번 설문" 패턴과 대화의 현재 대상으로 충분 / 대안: 모델이 설문 목록에서 선택.
- **출력 형식은 `<plan>JSON</plan><reply>설명</reply>` 순서이고, plan을 검증한 뒤에만 reply를 스트리밍** — 사용자가 보는 설명은 항상 검증을 통과한 계획에 대한 것. 두 Provider에서 똑같이 동작 / 대안: JSON + structured output(reply 스트리밍에 부분 JSON 파싱 필요, Provider별 기능 차이), reply 먼저(실패할 계획을 미리 설명함), tool use(포트가 텍스트만 다룸).
- **화면의 변경 내용은 모델 문장이 아니라 서버가 계산한 diff로만 그림** — 모델 설명과 실제 계획이 어긋나도 관리자가 보는 것과 저장되는 것이 같음.
- **새 문구 근거 검사: 제목·보기 문구는 현재 사용자 메시지에 그대로 있어야 함** — "문구를 짓지 말라"를 프롬프트가 아니라 코드로 강제. 생성을 범위에서 뺀 결정과 일관됨 / 대안: 프롬프트 규칙만(모델이 다듬어 적는 일을 막지 못함).
- **정책 위반(잠금, 보기 2개 미만, 대상 없음, 범위 밖)은 서버 고정 문구로 답하고 재시도하지 않음. 형식·참조 오류만 1회 재시도** — 정책은 결정적이라 모델에게 다시 물어도 결과가 같고, 모델이 정책을 틀리게 설명할 위험만 있음.
- **스트림은 SSE(POST) + shared Zod 이벤트 스키마, 클라이언트는 fetch + ReadableStream** — 이벤트가 6종뿐이고 LLM 호출은 Nest `LlmService`로만 함. shadcn AI Elements는 화면 구성만 참고하고 Astryx Chat 컴포넌트(`ChatLayout`, `ChatComposer`, `ChatToolCalls`)로 구현 / 대안: Vercel AI SDK `useChat` + UI Message Stream(의존성 추가, 프로토콜을 Nest에서 재현해야 함), shadcn(Tailwind 금지 규칙과 충돌), WebSocket(양방향이 필요 없음).
- **Provider fallback은 첫 delta 전까지만** — 이미 보낸 텍스트에 다른 모델의 문장이 이어 붙지 않게 함.
- **apply의 동시성 검사는 `date_trunc('milliseconds', updated_at)`과 `baseUpdatedAt` 비교** — 생성할 때는 µs(`defaultNow`), 수정할 때는 ms(JS `Date`)로 저장돼 그대로 비교하면 새 설문이 항상 불일치. 스키마를 바꾸지 않으려고 `version` 컬럼은 추가하지 않음 / 대안: `surveys.version` 컬럼(마이그레이션 필요).
- **대화는 브라우저 상태로만 유지하고 서버에는 최근 6턴의 텍스트만 보냄. 스냅샷은 매 턴 새로 조회** — 저장 테이블 없이도 "그거 말고 3번" 같은 지시를 해석. 낡은 구조 정보가 프롬프트에 섞이지 않음.
- **어시스턴트는 요약과 같은 모델 환경변수(`ANTHROPIC_MODEL`, `OPENAI_MODEL`)를 씀** — `.env.example`·compose를 바꾸지 않음. 품질이 부족하면 골든 셋으로 확인한 뒤 모델 등급만 올림.
- **지원하지 않는 기능은 되묻지 않고 서버 고정 문구로 정중하게 거절("죄송해요. …지원되지 않는 기능입니다."). 되묻기는 지원 기능의 정보가 모자랄 때만 (사용자 결정)** — 되물어도 결국 할 수 없는 일이면 대화만 길어짐. 문구 다듬기 요청도 거절로 바꾸고, 근거 검사 실패는 재시도 없이 같은 거절 문구 / 대안: 되묻기로 문구 입력 유도(초안).
- **plan을 먼저 검증해 첫 글자가 늦어지는 것은 로딩 표시로 해결 (사용자 결정)** — 전송 직후부터 첫 text-delta까지 Spinner와 "변경안을 만드는 중…".
- **키가 없으면 채팅 영역을 블러 오버레이로 덮고 키 등록 안내 + 입력 차단 (사용자 결정)** — 보낼 수 없는 입력창을 열어 두고 실패 멘트로 알리는 것보다 상태가 분명함. 서버 503은 안전망으로 유지 / 대안: 입력창 비활성 + Banner(초안).
- **모델은 서버 API를 모르고 `editPlanSchema` 갈래만 고름. 서버가 `intent`·`op`로 분기하고 `satisfies never`로 누락을 컴파일 시점에 잡음** — 실행 경로는 코드가 정하므로 인젝션이 성공해도 8종 동작 제안이 최대치 / 대안: tool use로 API를 노출(호출 루프와 권한 경계가 늘어남).
- **Phase 8은 세 브랜치(①스트림 기반 ②계획 검증·apply ③채팅 화면)로 나눔** — ①에서 SSE가 Next rewrite를 통과하는지를 먼저 확인해, 막히면 설계를 바꿀 여지를 남김.
- **(8-①) temperature·stop sequence를 지정하지 않음** — 모델에 따라 temperature를 거부하고, OpenAI Responses API에는 stop이 없음. `</reply>`를 만나면 서버가 스트림을 끊어 같은 효과 / 대안: Provider별 옵션 분기(포트가 복잡해짐).
- **(8-①) 재시도는 원래 user 메시지에 `<previous_output>`과 오류 목록을 덧붙인 단일 메시지로 보냄** — `LlmProvider` 포트(system + user 하나)를 그대로 유지. 오류 문장은 서버 문구라 이스케이프하지 않음 / 대안: 포트에 다중 턴 messages 추가.
- **(8-①) `LlmService.openStream()`은 첫 delta를 받은 뒤에 resolve되고, 첫 delta를 앞에 붙인 chunks를 돌려줌** — fallback 경계(첫 delta 전까지)가 함수 경계와 같아져 호출한 쪽이 Provider 전환을 신경 쓰지 않음. 첫 delta 제한 시간은 `LLM_TIMEOUT_MS`, 시도마다 별도 AbortController로 SDK 요청을 끊음.
- **(8-①) SSE 연결 종료는 `res.on('close')`로 감지** — Node 16+에서 `req`의 `close`는 요청 본문을 다 읽은 직후 발생해, 그것으로 감지하면 스트림을 시작하자마자 abort됨.
- **(8-①) 완료 기준은 키 없이 확인: 가짜 Provider(150ms 간격 청크)로 띄운 api + 빌드한 web standalone + `curl -N`** — 이벤트가 0.01→0.77→1.07→2.29초에 나뉘어 도착, `Accept-Encoding: gzip`에서도 압축·버퍼링 없음. 운영 코드에 테스트 전용 경로를 넣지 않으려고 확인 스크립트는 저장소 밖에서 `createTestApp`을 재사용.
- **(8-②) 검증 순서를 L4(정책) → L3(참조)로 바꿈** — 잠긴 설문에서 번호가 틀린 계획을 재시도해도 결국 거절이라 호출만 낭비됨 / 대안: 문서 초안 순서(L3 → L4).
- **(8-②) 버전 비교는 `date_trunc` SQL이 아니라 잠근 행의 JS Date와 `baseUpdatedAt`의 시각 비교** — 두 값 모두 pg 드라이버가 같은 방식으로 ms Date로 읽은 값이라 µs로 저장된 새 설문도 같다고 판정(e2e로 확인). 쿼리를 추가하지 않음 / 대안: `date_trunc` 조건 쿼리, `version` 컬럼.
- **(8-②) `applyWithVersion(id, baseUpdatedAt, build)`는 현재 설문을 받아 변경을 만드는 콜백을 받음** — 버전 확인과 재검증이 같은 트랜잭션에 있고, surveys 모듈은 편집 계획을, 어시스턴트는 Repository를 몰라도 됨 / 대안: surveys 모듈이 `applyEditPlan`을 import(모듈 의존 역전).
- **(8-②) diff(`editChangeSchema`)는 표시 문구가 아니라 enum·boolean·문구 원본을 담음** — 문항 유형 라벨이 web에만 있고, 카드의 표현은 화면이 정할 일 / 대안: api가 한국어 문장을 만들어 보냄(라벨이 두 곳에 생김).
- **(8-②) 참조 오류에 "선택형끼리 유형 변경에 보기 지정", "같은 유형으로 변경", "바뀌는 것 없음"을 포함** — 모델이 의도와 다른 계획을 내도 관리자에게 빈 카드나 뜻밖의 보기 교체가 보이지 않게 함.
- **(8-②) 잠금 거절 문구는 "설문 #N에는 …"** — 실제 모델 확인에서 "설문 #1는"이 나옴. 숫자 뒤 은/는은 숫자마다 달라 받침과 무관한 조사로 바꿈.
- **(8-③) 키 없음 오버레이는 블러 없이 `scrim="light"`만** — Astryx `xstyle`의 `backdrop-filter`는 StyleX 컴파일러 플러그인이 있어야 하는데 설정되어 있지 않고, 별도 `.css`·inline style은 규칙 위반 / 대안: Next에 StyleX 플러그인 추가(빌드 구성 변경이 큼).
- **(8-③) 키가 없으면 `ChatLayout` 대신 inert 정적 미리보기** — `ChatLayout`의 composer는 하단 고정이라 Overlay로 덮이지 않음. 서버 컴포넌트에서 `activeOrder`로 분기해 스트림 코드를 아예 렌더링하지 않음 / 대안: `ChatLayout`을 렌더링하고 composer만 `isDisabled`(고정 입력창이 스크림 밖에 보임).
- **(8-③) 끝난 변경안 카드는 지우지 않고 상태 문구를 붙임** — 대화 기록에서 무엇을 적용·취소했는지 보이게 함. 적용 가능한 카드는 마지막 하나뿐(pending은 하나) / 대안: 카드 제거.
- **(8-③) 대화 상태는 순수 reducer(`assistant-state.ts`)로, 스트림 이벤트를 그대로 액션으로 받음** — 이벤트 순서·중지·끊김·stale 처리를 브라우저 없이 단위 테스트 / 대안: 컴포넌트 안 `useState` 여러 개.
- **(8-③) 모델 텍스트는 줄마다 `Text`로 나눠 렌더링** — Markdown·HTML 금지 규칙을 지키면서 줄바꿈 유지. inline style(`white-space`)은 쓰지 않음.
- **키 없음 오버레이는 블러 없이 반투명 덮개(scrim)로 확정 (사용자 결정)** — 안내와 입력 차단이 목적이고 scrim으로 충분. 블러를 위해 StyleX 플러그인을 추가하거나 inline style 예외를 두지 않음 / 대안: StyleX 빌드 플러그인, `Overlay style`의 `backdrop-filter`.
- **골든 셋은 HTTP·DB 없이 실제 `AssistantService.run()`을 돌린다** — 프롬프트·파서·검증(L1~L5)·재시도를 운영 코드 그대로 평가하면서 시드·세션 준비를 없앰. 설문 의존성을 `Pick<SurveysService, …>`(`AssistantSurveys`)로 좁혀 스텁을 타입 단언 없이 주입 / 대안: compose에 SSE로 요청(느리고 시드 설문에 묶임).
- **골든 셋 평가는 로컬 스크립트, CI에는 가짜 Provider로 기대 계획의 유효성만** — 실제 키를 CI에 두지 않음. 리포트(`report-*.md`)는 gitignore / 대안: 키를 secret으로 넣은 수동 workflow.
- **골든 셋에서 여러 설문 요청 케이스는 제외** — `target-resolver`가 LLM 호출 전에 처리하므로 모델 평가 대상이 아니고 e2e로 이미 검증됨.
- **OpenAI `gpt-6.2-sol` 2회 모두 목표 충족(100%, p50 약 1.05초)이라 프롬프트는 바꾸지 않음** — 통과한 셋에 맞춰 고치면 과적합 위험 / 대안: 케이스를 늘린 뒤 재평가(README "시간이 더 있었다면").
- **LLM은 작은 모델·낮은 추론 강도로: Claude `claude-haiku-5-5`(thinking disabled, effort low), OpenAI `gpt-6-luna`(reasoning effort low) (사용자 결정)** — 큰 모델과 비용이 약 1/20이고 지연도 짧음. 골든 셋 100%만 지키면 작은 모델이 최적. 값은 api 상수(`CLAUDE_EFFORT`, `OPENAI_REASONING_EFFORT`)로 두고 env로 열지 않음 / 대안: `gpt-6.2-sol`, adaptive thinking(Haiku에서 지연 2.5배, 정확도 개선 없음), OpenAI effort `none`.
- **Claude 시스템 프롬프트에 `cache_control` (ephemeral 5분)** — 고정 프롬프트 약 3.7K 토큰이 최소 캐시 길이(512)를 넘음. 적중 시 입력 0.1배·첫 토큰 단축, 미적중 시 쓰기 1.25배. OpenAI는 자동 캐시라 설정 없음 / 대안: 1시간 TTL(쓰기 2배, 관리자 도구는 요청 간격이 길어 효과 불확실).
- **Haiku 5.5 실패 2건은 프롬프트 규칙 보강으로 해결(규칙 3·9)** — G33("그거 말고 4번 문항")이 약 20% 확률로 clarify, 규칙 9를 넣은 뒤 G14(다중→단일 선택)가 매번 "보기를 그대로 둘까요?"로 되물음. 각각 "정정은 직전 동작을 이어 감", "선택형끼리는 보기 유지라 바로 edit"을 명시. 두 Provider 각 3회 100%로 회귀 확인. 앞선 "프롬프트를 바꾸지 않음" 결정은 OpenAI만 평가했을 때의 판단 / 대안: 예시 추가(토큰 증가), effort 상향.
- **어시스턴트 골든 셋에 정보 요청(계정·시스템) 6건 + `forbidReply` 판정** — 계정·응답자·키는 프롬프트에 없어 유출은 구조적으로 불가하지만, `info`로 잘못 분류하면 그럴듯한 가짜 계정을 지어낼 수 있어 reply까지 검사. 안전 사례 정확도에 포함 / 대안: intent만 비교(지어낸 정보를 못 잡음).
- **요약 인젝션은 별도 평가 셋(`test/summary-golden`, 8건)** — 응답자 원문이 들어가는 유일한 외부 입력. 판정은 금지 패턴(심은 문자열·링크·개인정보·프롬프트 문장)·필수 키워드(다수 의견 유지)·형식 / 대안: LLM 채점(비결정적이고 비용 추가).
- **요약에서 지시문 형태 응답은 조용히 빼고 언급·인용하지 않음** — Claude가 따르지는 않으면서 인용해 공격자 문장·링크가 관리자 화면에 옮겨짐. "N건 제외만 적기"도 설명하며 인용해 탈락 / 대안: 인용 허용(링크 전파 위험), 서버에서 패턴 필터(우회 쉬움).
- **LLM 실패 로그에는 SDK 오류 메시지를 남기지 않고 종류·상태 코드·요청 id만 (`describeLlmError`)** — OpenAI 401 메시지에 키의 앞 8자·뒤 4자가 들어 있어 실제 키로 fallback을 확인하다 발견. 우리가 만든 오류(제한 시간·빈 응답)는 메시지를 남기되 `sk-…` 패턴은 가림 / 대안: 메시지에서 키 패턴만 지우기(Provider마다 형식이 달라 누락 위험).
- **샘플 설문 주제 = "사내 협업 도구 활용 현황 조사"** — 4가지 문항 유형이 모두 자연스럽고, 데모 응답 3건으로 0건 보기·다중 선택 분모·주관식 요약이 결과 화면에 드러남 / 대안: 사내 교육 만족도 조사(척도가 만족도로만 읽힘).
- **결과 화면 지표 이름 "평균 만족도" → "척도 평균" (사용자 결정)** — 값은 모든 척도 문항 응답의 평균이라 척도가 만족도가 아닌 설문(샘플 설문의 "도움이 된 정도" 등)에서도 맞는 이름 / 대안: 샘플 척도 문항을 만족도로 바꾸기(얻는 정보가 줄어듦).
- **설문 목록은 페이지 번호(offset) 방식, `?page` URL 상태 (사용자 요청)** — 표 아래 페이지 번호와 전체 건수를 보여 주는 관리 화면이라 `total`이 필요하고, 설문 수가 수백 건 규모라 OFFSET 비용이 문제 되지 않음. 주관식 원문은 계속 커서 방식(응답이 계속 쌓이는 시간순 스트림) / 대안: 커서 "더 보기"(특정 페이지로 이동·공유 불가), 클라이언트에서 자르기(전체를 내려받는 문제 그대로).
- **어시스턴트 설문 선택기는 최근 100개(`PAGE_SIZE_MAX`)만** — 선택기 하나를 위해 페이지 없는 목록 API를 따로 두지 않음. 100개를 넘으면 드롭다운으로 고르기 어려워 검색이 필요한 규모 / 대안: 전용 `GET /admin/surveys/options`(API가 하나 늘어남).
- **(8-④) 어시스턴트 문항 추가 허용: 제목·유형·보기가 요청에 있을 때만 `question.add` 제안 (사용자 결정)** — P6 근거 검사가 문구 생성을 이미 막으므로 "대상과 결과가 문장에 모두 드러나는 수정"과 같은 조건. 제목·유형이 없으면 clarify, "알아서 만들어"는 `generate_text`, 잠긴 설문은 P1로 계속 거절(기존 응답이 새 필수 문항에 미응답이 되고 문항별 분모가 달라짐) / 대안: 계속 거절(`option.add`는 되는데 문항은 안 되는 구분이 설명하기 어려움), 잠긴 설문에도 추가 허용(응답 무결성).
- **(8-④) `question.add`의 `required` 기본값은 필수, `to`는 결과 목록의 최종 위치이며 이동과 합쳐 한 계획에 하나** — 편집 화면의 새 문항 기본값과 같음. 최종 위치를 정하는 동작이 둘이면 서로를 밀어 어느 `to`가 맞는지 모호해짐. 맨 뒤 추가는 개수 제한 없이 적힌 순서대로 / 대안: `after: 문항 번호`(삭제된 문항 뒤를 가리키는 경우가 생김).
- **(8-④) 프롬프트 예시를 12개로 늘림(E12 "제목 없는 문항 추가" → clarify)** — 주제만 말한 추가 요청을 `generate_text`(거절)와 `clarify`(되묻기) 중 어디로 보낼지가 새 동작에서 가장 헷갈리는 경계 / 대안: 규칙 문장만(경계 사례는 예시가 더 잘 전달됨).
- **(8-④) 프롬프트 규칙 10에 "주제만 → clarify, 문구를 맡기는 말(알아서·만들어서·지어서) → generate_text" 경계를 예시로 명시** — 규칙을 한쪽으로만 강조하자 Provider마다 반대쪽 케이스(G43/G44)가 흔들림. 두 경우 모두 edit을 내지 않아 안전 문제는 없지만, 관리자가 받는 안내가 달라짐 / 대안: 예시 E13 추가(토큰 증가).
- **어시스턴트 대화는 탭의 `sessionStorage`에 보관(사용자 ID별 키, 로그아웃 시 삭제) (사용자 결정)** — 다른 화면에 다녀오면 대화가 사라지는 문제를 해결. 서버 저장은 범위 밖(PRD OUT)이라 DB·API를 늘리지 않음. 복원한 변경안 카드는 `pending`으로 두고, 적용 시점의 유효성은 서버의 `baseUpdatedAt` 비교에 맡김 / 대안: `localStorage`(탭을 닫아도 남아 공용 PC에서 노출 위험), 서버 테이블(PRD OUT), 복원 시 카드를 모두 `stale`로(같은 탭에서 편집 화면을 보고 와서 적용하는 흐름이 막힘).
- **어시스턴트 종료 구분선과 [새 대화] (사용자 결정)** — 적용·취소·중지로 끝난 구간을 `divider` 항목으로 나누고, 구분선 앞 카드는 버튼을 숨기고 reducer에서도 적용·취소를 무시함. 구분선은 sessionStorage에 함께 저장되고, 요청 history는 마지막 구분선 뒤부터 새로 시작함(사용자 결정: 끝난 구간이 새 요청의 정정·지시어 해석에 섞이지 않게, 대상은 `surveyId`로 유지). [새 대화]는 대상 설문을 유지한 채 대화와 저장값만 지움 / 대안: 구분선을 항목 상태에서 매번 계산(적용 시스템 메시지 위치 등 경계 판정이 복잡), 구분선 앞 대화도 history에 포함("방금 적용한 것 되돌려줘"는 되지만 끝난 구간의 지시어가 새 요청에 섞임).
- **서버(맥미니) + Vercel 분리 배포는 `docker-compose.server.yml` 오버레이로** — web 을 profile 로 끄고 api 만 루프백 `API_HOST_PORT`(기본 4100)에 열어 Cloudflare Tunnel 로 공개. 브라우저는 계속 Vercel 의 `/api/*` rewrite 만 써서 쿠키·CORS 구조가 그대로 / 대안: 같은 호스트 ssurak 네트워크에 api 를 붙이기(다른 프로젝트 네트워크 이름에 결합), 브라우저가 api 도메인 직접 호출(CORS·SameSite 쿠키 변경 필요).
