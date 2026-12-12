# CLAUDE.md

Evalur: **설문 응답·결과 집계 웹 서비스**.
작업 전에 반드시 [docs/SPEC.md](docs/SPEC.md)를 끝까지 읽고, 그 문서를 단일 기준(source of truth)으로 삼습니다.

## 참조 문서 (우선순위 순)

1. [docs/SPEC.md](docs/SPEC.md): 상수, 도메인 규칙, 에러 코드, API, 화면, 테스트, **Phase별 완료 기준**
2. [docs/BACKEND_DESIGN.md](docs/BACKEND_DESIGN.md), [docs/FRONTEND_DESIGN.md](docs/FRONTEND_DESIGN.md): 모듈·화면 단위 상세 설계. 편집 어시스턴트는 [docs/ASSISTANT_DESIGN.md](docs/ASSISTANT_DESIGN.md)(정책·API·화면)와 [docs/ASSISTANT_PROMPT.md](docs/ASSISTANT_PROMPT.md)(출력 품질)
3. [ARCHITECTURE.md](ARCHITECTURE.md): 전체 구조, 폴더 구조, 데이터 모델, 저장 프로시저 해설
4. [docs/PRD.md](docs/PRD.md): 요구사항 ID(F-*), 범위(MVP/OUT)와 근거
5. [docs/DECISIONS.md](docs/DECISIONS.md): 설계 결정 기록
6. `apps/api/src/db/schema.ts`, `apps/api/drizzle/*.sql`: DB 기준값. 테이블·enum 이름을 임의로 바꾸지 않습니다.

## 작업 방식

- **SPEC.md 10장의 Phase 순서대로** 진행합니다. 한 Phase의 ✅ 완료 기준을 직접 실행해 확인한 뒤 커밋하고 다음 Phase로 넘어갑니다. 기준을 만족하지 못하면 다음 Phase를 시작하지 않습니다.
- **작업 단위마다 브랜치를 만들고 PR로 올립니다.** 브랜치 이름은 `feat/phase-<n>-<요약>`, `fix/<요약>`, `docs/<요약>` 형식입니다. 작업이 끝나면 push하고 `gh pr create`로 PR을 만듭니다(base: main). PR 본문에는 변경 요약, 요구사항 ID, 완료 기준 확인 결과, 테스트 결과, 리뷰 포인트를 적습니다. main에 직접 커밋하지 않습니다.
- 선행 PR이 아직 병합되지 않아 그 위에 이어서 작업할 때도 **PR의 base는 main**으로 둡니다. 본문에 "#N 먼저 병합"을 적습니다. base를 선행 브랜치로 두면, 선행 PR이 먼저 병합된 뒤 이 PR이 선행 브랜치로 병합되어 main에 반영되지 않는 문제가 생깁니다(#3에서 실제로 겪음).
- 커밋 메시지는 `<scope>/<prefix>: 설명` 형식입니다. scope는 `api`, `web`, `shared`, `infra`, `docs`, prefix는 `feat`, `fix`, `refactor`, `test`, `chore`, `docs`이며 관련 요구사항 ID를 본문에 적습니다.
- 설계 판단을 내리면 [docs/DECISIONS.md](docs/DECISIONS.md)에 한 줄씩(결정 — 이유 / 대안) 추가합니다.
- SPEC에 없는 기능은 추가하지 않습니다. 애매하면 PRD의 "범위 밖" 목록을 확인한 뒤 질문합니다.
- 설계와 다르게 구현해야 하면 **SPEC과 상세 설계 문서를 먼저 고친 뒤** 구현합니다.
- 패키지 매니저는 **pnpm만** 씁니다. npm·yarn·npx로 의존성을 설치하지 않고, 의존성은 `pnpm --filter <패키지> add <dep>`로 추가합니다.

## 필수 조건 (모든 변경은 이 조건을 깨지 않아야 함)

- 로그인 기능. 관리자와 응답자 권한 분리 (응답자는 관리자 API·화면 사용 불가)
- 관리자: 설문 등록·수정, 문항별 집계 화면 (**집계는 저장 프로시저** `sp_survey_stats`)
- 응답자: 설문 응답 제출
- `.env.example` → `.env` 복사 후 **`docker compose up` 한 번으로 실행**
- 실행 시 관리자·응답자 테스트 계정 자동 생성
- **LLM API 키가 없어도** 나머지 기능은 정상 동작
- **Windows Docker Desktop**에서도 같은 방법으로 실행

## 구성

pnpm 10 workspaces + Turborepo 2. Node 22. **저장소 전체 ESM** (`"type": "module"`, `module: nodenext`).

| 경로 | 패키지 | 역할 |
| --- | --- | --- |
| `apps/web` | `@survey/web` | Next.js 16 App Router + Astryx. **유일한 프론트엔드**. 관리자는 같은 앱의 `/admin` 메뉴 |
| `apps/api` | `@survey/api` | NestJS 12 (ESM) + Drizzle ORM + PostgreSQL 16 |
| `packages/shared` | `@survey/shared` | **SSOT**: Zod 스키마, `z.infer` 타입, enum, 에러 코드. `tsc`로 `dist/` 빌드 |

버전 주의:

- TypeScript는 **~6.0**으로 고정합니다(Nest CLI 12의 요구사항). 7.x로 올리지 않습니다.
- api는 Nest 12 스타터 구성을 따릅니다(Vitest 4, oxlint).
- ESM이므로 상대 import에는 **`.js` 확장자**를 붙입니다(`./db/client.js`).

## 명령어

```bash
pnpm install
pnpm db:up                                 # 로컬 개발용 DB (호스트 5433)
pnpm db:migrate && pnpm db:seed            # 루트 .env 의 DATABASE_URL 사용 (tsx)
pnpm dev                                   # turbo: shared watch + api(nest --watch) + web(next dev)
pnpm lint && pnpm typecheck && pnpm test
pnpm test:e2e                              # api e2e (먼저 pnpm db:up — 테스트 DB evalur_test 는 자동 생성)
pnpm test:ui                               # Playwright 브라우저 E2E (먼저 docker compose up -d --build --wait, 최초 1회 pnpm --filter @survey/e2e install:browsers)
pnpm db:generate                           # schema.ts 변경 → drizzle/ 에 마이그레이션 생성
pnpm --filter @survey/api exec drizzle-kit generate --custom --name=<name>   # 프로시저 등 raw SQL
docker compose up --build                  # 전체 서비스 실행 (http://localhost:3000)
docker compose down -v                     # DB 볼륨까지 초기화
```

## 규칙

### SSOT (packages/shared)

- 요청 body, 응답 DTO, 에러 형식과 코드, enum, 프로시저 결과 형태는 **`packages/shared`에만** 정의합니다. web과 api에서 다시 선언하지 않습니다.
- 타입은 `z.infer<typeof schema>`로만 만듭니다. 스키마와 따로 노는 interface를 손으로 쓰지 않습니다.
- api는 `ZodValidationPipe(schema)`로 입력을 검증합니다. class-validator와 nestjs-zod는 쓰지 않습니다.
- api Controller는 반환 직전에 shared 응답 스키마로 **`parse`**합니다(내부 필드 유출 차단).
- web은 같은 스키마를 폼 검증(`safeParse` → 필드 에러)과 API 응답 parse에 씁니다. 폼 라이브러리는 쓰지 않습니다.
- DB enum(Drizzle `pgEnum`)의 값 목록은 shared의 상수 배열(`ROLES` 등)에서 가져옵니다.
- 에러 코드를 추가하면 `ERROR_CODES`와 `ERROR_MESSAGES`를 함께 고칩니다. `satisfies Record<ErrorCode, string>`가 누락을 잡아냅니다.
- 화면에 노출되는 Zod 규칙에는 한국어 메시지를 직접 적습니다. 기본 문구는 `z.locales.ko()`입니다.

### 코딩

- **타입 단언(`as`)과 non-null 단언(`!`) 금지**: `as`, `as unknown as`, `as any`, `value!`를 쓰지 않습니다. 타입 가드, `satisfies`, 스키마 parse로 해결합니다. 테스트 fixture도 완전한 타입으로 작성합니다.
- 계층은 Controller(HTTP·검증) → Service(규칙) → Repository(Drizzle)입니다. 다른 모듈의 Repository를 직접 import하지 않습니다.
- Nest 생성자 주입은 항상 `@Inject(Token)`을 명시합니다(Vitest의 데코레이터 메타데이터 지원에 기대지 않음).
- 오류는 `throw new AppException(code, { message?, details? })`로만 던집니다. 상태 코드는 `ERROR_STATUS[code]`로 정해집니다.
- 상태 전이처럼 규칙이 표로 정리되는 로직은 순수 함수로 분리하고 단위 테스트를 붙입니다.
- 주석은 코드만으로 드러나지 않는 제약과 이유만 한국어로 씁니다.

### 권한

- **보안 경계는 NestJS Guard뿐입니다.** `JwtAuthGuard`(Passport `jwt` 전략)와 `RolesGuard`는 **전역(APP_GUARD)**으로 등록합니다. 공개 라우트만 `@Public()`으로 엽니다.
- 관리자 컨트롤러에는 클래스 단위 `@Roles('admin')`를, 응답 제출에는 `@Roles('respondent')`를 붙입니다.
- web의 `proxy.ts`와 admin `layout.tsx` 리다이렉트는 화면 편의용입니다. 이것만으로 권한을 막았다고 판단하지 않습니다.
- `user_id`는 항상 세션(`@CurrentUser()`)에서 가져옵니다. 요청 body나 query에서 받지 않습니다.
- 인증은 JWT(HS256)를 `HttpOnly; SameSite=Lax; Path=/` 쿠키에 담습니다. payload에는 `sub`·`ver`(token_version)만 넣고 역할은 매 요청 DB에서 읽습니다. 로그아웃은 `token_version += 1`로 폐기합니다. `JWT_SECRET`은 api 컨테이너에만 주입합니다.
- 응답자에게 공개되지 않은 설문(draft)은 403이 아니라 404로 응답합니다.

### DB / 저장 프로시저

- 테이블 변경은 `apps/api/src/db/schema.ts`를 고친 뒤 `pnpm db:generate`로 반영합니다. 생성된 마이그레이션 SQL은 손으로 고치지 않습니다.
- 프로시저는 custom 마이그레이션에 `CREATE OR REPLACE PROCEDURE`로 작성합니다. 수정할 때는 **새 마이그레이션**을 추가하고, 이미 적용된 파일은 고치지 않습니다.
- **`drizzle-kit generate --custom`으로 만든 빈 파일은 바로 내용을 채우고, 채우기 전에는 어떤 DB에도 migrate를 실행하지 않습니다.** 빈 파일이 한 번 적용되면 이력에 남아 다시 실행되지 않습니다(0003에서 실제로 겪음). 확인 방법: `drizzle.__drizzle_migrations.hash`가 파일의 sha256과 같은지 비교합니다.
- 프로시저 결과는 반드시 `surveyStatsSchema.parse()`로 확인합니다. jsonb 안의 `count()` 값은 `::int`로 캐스팅합니다(bigint는 문자열로 넘어옴).
- raw SQL은 Drizzle `sql` 템플릿의 파라미터 바인딩으로만 씁니다. `sql.raw()`나 문자열 연결은 금지입니다(스키마 CHECK의 상수만 예외).
- **Drizzle `sql`` 안에서 상관 서브쿼리로 바깥 컬럼(`${surveys.id}`)을 참조하지 않습니다.** 단일 테이블 select에서는 `"id"`로 렌더링되어 서브쿼리 안쪽 컬럼으로 해석됩니다. GROUP BY 서브쿼리 + JOIN을 씁니다.
- 트랜잭션(`tx`) 안에서는 `Promise.all`로 쿼리를 병렬 실행하지 않습니다. 커넥션 1개를 공유하므로 pg가 deprecation 경고를 냅니다.
- 시드는 여러 번 실행해도 결과가 같아야 합니다(`ON CONFLICT DO NOTHING`, 존재 확인 후 건너뜀).
- 응답이 1건 이상인 설문은 문항과 보기 구조 변경을 막습니다(409 `SURVEY_LOCKED`).

### 프론트엔드 (Astryx 디자인 시스템)

- UI는 **Astryx**(`@astryxdesign/core`, `theme-neutral`)만 씁니다. Tailwind, shadcn, 차트·폼·상태관리 라이브러리를 추가하지 않습니다.
- CLI는 `apps/web`에서 `pnpm exec astryx <cmd>`로 실행합니다.
- 새 화면은 템플릿에서 시작합니다: `astryx build "<idea>"` → `astryx template <id> <path>`. 화면별 템플릿은 FRONTEND_DESIGN.md의 2장에 있습니다.
- 컴포넌트를 쓰기 전에 `astryx component <Name>`으로 props를 확인합니다. 텍스트는 `label` prop으로 받고, boolean은 `is*`/`has*`로 시작합니다.
- 원시 `<div>/<span>`, 하드코딩한 `#hex/px`, 별도 `.css`, `@apply`를 쓰지 않습니다. `Stack`, `HStack`, `Grid`, 토큰을 씁니다.
- `Badge`는 숫자에만 씁니다. 상태 표시는 `Token`이나 `StatusDot`으로 합니다. 밀도 높은 데이터는 `Table`이나 `List`로 보여줍니다.
- 집계 분포는 `ProgressBar`로 표시합니다.
- 주관식 원문과 LLM 요약은 `Text`로 일반 텍스트만 렌더링합니다. `dangerouslySetInnerHTML`과 `Markdown`은 금지입니다.
- 브라우저는 `/api/*`(Next rewrite → api:4000)만 호출합니다. api 주소를 클라이언트 코드에 하드코딩하지 않습니다. `NEXT_PUBLIC_*` 환경변수는 쓰지 않습니다.
- 배포 전 `pnpm exec astryx doctor --built <dir>`로 확인합니다.

### LLM

- Provider는 Claude(`ANTHROPIC_API_KEY`)와 ChatGPT(`OPENAI_API_KEY`) 두 개입니다. 호출 순서는 관리자 설정(`app_settings.llm.providerOrder`, 기본 Claude → ChatGPT)을 따르고, 실패하면 다음 Provider로 넘어갑니다. **키가 없는 Provider는 후보에서 빠질 뿐 오류가 아닙니다.**
- 키가 하나도 없으면 요약 API만 `503 LLM_DISABLED`를 반환하고, web은 요약 버튼을 끄고 안내 문구를 표시합니다. **다른 기능에 영향을 주면 안 됩니다.**
- LLM 호출은 `LlmService.generate()`로만 합니다. SDK를 다른 곳에서 직접 부르지 않습니다. 테스트는 `createTestApp({ llmProviders })`에 `FakeLlmProvider`를 넣어 네트워크 없이 검증합니다.
- 키는 api 컨테이너에만 주입합니다.
- 모델은 `ANTHROPIC_MODEL`, `OPENAI_MODEL` 환경변수로 받습니다. 주관식 원문은 프롬프트 안에서 구분자로 감싸고 이스케이프해 데이터로 넘깁니다.
- 키 값은 DB·API 응답·로그·화면 어디에도 남기지 않습니다. 설정 화면은 등록 여부(boolean)만 보여 줍니다.

### Docker / Windows 호환

- 컨테이너 시작 로직은 Node 스크립트로 작성합니다. `.sh` 엔트리포인트는 쓰지 않습니다(CRLF 문제).
- `.gitattributes`의 `* text=auto eol=lf`를 유지합니다.
- `db`와 `api`는 외부 포트를 열지 않습니다. 외부에 여는 것은 `web:3000`뿐입니다.
- **빌드 시점에 쓰는 환경변수는 `turbo.json`의 `env`에 선언합니다.** Turborepo strict env 모드는 선언하지 않은 변수를 태스크에 넘기지 않습니다. 실제로 `API_INTERNAL_URL`이 빠져 rewrite 주소가 localhost로 고정된 적이 있습니다.
- `.env.example`은 복사만 하면 동작해야 합니다. 새 환경변수를 추가하면 `.env.example`, `docker-compose.yml`, README를 함께 고칩니다.

### 테스트

- 모든 패키지에서 Vitest를 씁니다. api의 HTTP e2e는 Supertest를 씁니다. 프로시저 통합 테스트는 실제 Postgres에서 실행합니다.
- 브라우저 E2E(`e2e/`)는 compose로 띄운 서비스를 대상으로 하고, **매번 새 설문을 만들어** 반복 실행해도 결과가 같게 합니다. 공용 상태(LLM 순서 등)를 바꾸는 테스트는 `beforeEach`/`afterEach`에서 기본값으로 되돌립니다. Astryx Toast·완료 문구는 live region에도 같은 텍스트가 있으니 role(heading 등)이나 `.first()`로 찾습니다.
- e2e는 `createTestApp()`(실제 AppModule)과 `expectApiError(res, {status, code})`로 **에러 코드까지** 검증합니다.
- 반드시 있어야 하는 테스트:
  - 응답자가 `/admin/*`를 호출하면 403, 비로그인은 401
  - 중복 응답은 409 `ALREADY_RESPONDED`
  - 잠긴 설문의 구조 변경은 409 `SURVEY_LOCKED`
  - 프로시저: 응답 0건, 응답 0건인 보기, 다중 선택 분모, 척도 분포, 없는 ID
  - LLM 키가 없을 때 summary는 503이고 stats는 200

### README

- 다음 항목을 계속 갱신합니다: 실행 방법과 테스트 계정, 설계하면서 고민한 점.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
