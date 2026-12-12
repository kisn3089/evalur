# ARCHITECTURE

설문 응답·결과 집계 서비스의 구조 문서입니다. 구현 기준(상수·API·Phase)은 [docs/SPEC.md](docs/SPEC.md)를 따릅니다. 하나의 프론트엔드 화면(Next.js)에서 관리자와 응답자를 권한으로 구분하고, 백엔드(NestJS)는 권한 확인과 데이터 처리를 맡습니다. 두 앱은 pnpm 모노레포 하나에 있고, Zod 스키마와 타입은 `packages/shared` 한 곳(SSOT)에서 정의해 양쪽이 같이 씁니다.

---

## 1. 기술 스택

| 영역 | 선택 | 비고 |
| --- | --- | --- |
| 모노레포 | pnpm 10 workspaces + Turborepo 2 | `apps/*`, `packages/*`. 저장소 전체를 **ESM**으로 통일 |
| 런타임 | Node.js 22 LTS | Docker 베이스 `node:22-alpine` |
| 언어 | TypeScript 6.0 (strict, `noUncheckedIndexedAccess`) | Nest CLI 12가 6.0을 요구하므로 7.x 대신 6.0으로 고정 |
| 프론트엔드 | Next.js 16.4 (App Router, Turbopack), React 19 | 프론트엔드는 이 앱 하나. 관리자 메뉴는 권한에 따라 표시 |
| 디자인 시스템 | Astryx 0.7.17 (`@astryxdesign/core`, `theme-neutral`) | 미리 빌드된 CSS를 쓰므로 StyleX 컴파일 불필요. 화면은 템플릿에서 시작 |
| 백엔드 | NestJS 12 (ESM) | 전역 Guard로 인증·인가, Pipe로 Zod 검증. 상세는 [docs/BACKEND_DESIGN.md](docs/BACKEND_DESIGN.md) |
| ORM | Drizzle ORM 0.45 + drizzle-kit 0.31 | 테이블은 TS 스키마로 정의. 저장 프로시저는 custom SQL 마이그레이션으로 관리 |
| DB | PostgreSQL 16 | 집계용 저장 프로시저 `sp_survey_stats` |
| 공통 계약 | Zod 4 (`packages/shared`) | 요청·응답·에러 스키마, enum, 타입(`z.infer`). 한국어 locale(`z.locales.ko`) |
| 인증 | bcryptjs 해시, JWT(`@nestjs/jwt` + Passport `passport-jwt`), httpOnly 쿠키 | 순수 JS라 alpine과 Windows에서 안전. 폐기는 `users.token_version` |
| LLM (선택) | Claude(`@anthropic-ai/sdk`) + ChatGPT(`openai`) | 관리자 설정 순서로 호출, 실패 시 다음 Provider로 fallback. 키가 있는 Provider만 사용하고, 하나도 없으면 요약 기능만 꺼짐 |
| 테스트 | Vitest 4 (shared, web, api), Supertest (api e2e), Playwright (e2e) | 통합 테스트는 실제 Postgres 사용 |
| 린트 | oxlint (api), ESLint 9 + eslint-config-next (web) | 각 프레임워크 스타터의 기본 구성을 따름 |
| CI | GitHub Actions | lint, typecheck, test(Postgres service), docker build |

---

## 2. 시스템 아키텍처

```mermaid
flowchart LR
  subgraph Browser
    U[관리자 / 응답자]
  end

  subgraph compose["docker compose"]
    direction LR
    WEB["web<br/>Next.js 16 :3000<br/>Astryx UI"]
    API["api<br/>NestJS 12 :4000<br/>JwtAuthGuard · RolesGuard<br/>ZodValidationPipe"]
    MIG["migrate (one-shot)<br/>drizzle migrate + seed"]
    DB[("db<br/>PostgreSQL 16<br/>sp_survey_stats")]
  end

  LLM["LLM API<br/>(선택)"]

  U -- "HTTPS :3000<br/>페이지 + /api/*" --> WEB
  WEB -- "rewrite /api/* → api:4000<br/>RSC fetch (쿠키 전달)" --> API
  API -- "Drizzle (파라미터 바인딩)<br/>CALL sp_survey_stats" --> DB
  MIG -- "마이그레이션 · 테스트 계정 생성" --> DB
  API -. "키가 있을 때만" .-> LLM

  SHARED[["packages/shared<br/>Zod 스키마 · 타입 · enum (SSOT)"]]
  SHARED -. import .-> WEB
  SHARED -. import .-> API
```

### 핵심 결정

1. **브라우저는 web(:3000)만 호출합니다.** Next.js `rewrites`로 `/api/*`를 `http://api:4000/*`에 넘깁니다.
   - 브라우저 입장에서는 같은 출처(same-origin)라 CORS 설정이 필요 없습니다.
   - JWT를 담은 인증 쿠키를 `httpOnly; SameSite=Lax`로 그대로 쓸 수 있습니다(브라우저 JS가 토큰을 다루지 않음).
   - api 포트는 외부에 열지 않습니다.
2. **실제 권한 확인은 api에서만 합니다.** web의 `proxy.ts`와 관리자 layout에서 하는 리다이렉트는 화면 편의를 위한 것이고, 보안 경계가 아닙니다. 관리자 API는 모두 NestJS `RolesGuard('admin')`를 통과해야 합니다.
3. **계약(Contract)은 한 곳에서 정의합니다.** 요청 body, 응답 DTO, 저장 프로시저 결과 형태가 모두 `packages/shared`의 Zod 스키마입니다.
   - api는 요청을 `ZodValidationPipe`로 검증하고, 프로시저 결과를 `schema.parse()`로 확인합니다.
   - web은 같은 스키마를 폼 검증(`schema.safeParse` → 필드 에러 매핑)과 응답 파싱에 씁니다. 상세는 [docs/FRONTEND_DESIGN.md](docs/FRONTEND_DESIGN.md)에 있습니다.
4. **집계는 DB에서 합니다.** 저장 프로시저 `sp_survey_stats`가 문항별 결과를 jsonb 하나로 반환합니다(6장).

---

## 3. 폴더 구조

```text
evalur/                                     ✅ = 구현됨, 나머지는 설계 단계
├─ apps/
│  ├─ web/                                   # Next.js 16 – 유일한 프론트엔드
│  │  ├─ src/
│  │  │  ├─ proxy.ts                         # 인증 쿠키가 없으면 /login (편의용 1차 차단)
│  │  │  ├─ astryx-themes.ts                 ✅ `astryx theme add neutral` 생성 파일
│  │  │  ├─ app/
│  │  │  │  ├─ layout.tsx · providers.tsx    ✅ <Theme>, LinkProvider(next/link)
│  │  │  │  ├─ globals.css                   ✅ astryx reset/base CSS
│  │  │  │  ├─ health/route.ts               ✅ compose healthcheck
│  │  │  │  ├─ page.tsx                      ✅(임시) → 역할별 리다이렉트
│  │  │  │  ├─ login/page.tsx                # astryx `login-card` 템플릿
│  │  │  │  └─ (app)/                        # 로그인 필요 영역 (AppShell + SideNav)
│  │  │  │     ├─ layout.tsx                 # /auth/me 조회, 역할별 메뉴
│  │  │  │     ├─ surveys/[id]/              # 응답자: 목록·응답
│  │  │  │     └─ admin/                     # 관리자 메뉴 (같은 앱, 같은 셸)
│  │  │  │        ├─ layout.tsx              # role !== 'admin' → redirect
│  │  │  │        └─ surveys/{new, [id]/edit, [id]/results}
│  │  │  ├─ features/{survey-editor, respond}/  # 화면 단위 클라이언트 로직 (reducer, 변환 함수)
│  │  │  ├─ components/                      # 공통 UI 조합 (app-nav, status-token …)
│  │  │  └─ lib/{api, session.ts, form}/     # serverApi / clientApi, getSession, zod issue 매핑
│  │  └─ next.config.ts                      ✅ output:'standalone', rewrites(/api → api:4000)
│  │
│  └─ api/                                   # NestJS 12 (ESM)
│     ├─ src/
│     │  ├─ main.ts                          ✅ helmet, cookie-parser, shutdown hooks
│     │  ├─ app.module.ts                    ✅ (전역 Guard·Filter는 다음 단계)
│     │  ├─ health/health.controller.ts      ✅ GET /health (DB ping)
│     │  ├─ config/env.ts                    # envSchema (zod) 즉시 검증
│     │  ├─ db/
│     │  │  ├─ schema.ts                     ✅ Drizzle 테이블·enum·제약
│     │  │  ├─ client.ts · db.module.ts      ✅ pg Pool, DRIZZLE provider
│     │  │  └─ pg-errors.ts                  # SQLSTATE 판별
│     │  ├─ common/{decorators, guards, pipes, errors}/
│     │  ├─ modules/{auth, surveys, responses, stats, summaries}/
│     │  └─ scripts/
│     │     ├─ migrate.ts                    ✅ drizzle-orm/node-postgres/migrator
│     │     └─ seed.ts                       ✅ 테스트 계정·샘플 설문 (멱등)
│     ├─ drizzle/                            ✅ 마이그레이션 (이미지에 그대로 복사)
│     │  ├─ 0000_init.sql                    ✅ drizzle-kit generate
│     │  └─ 0001_sp_survey_stats.sql         ✅ drizzle-kit generate --custom (저장 프로시저)
│     ├─ test/                               # e2e(Supertest) + 프로시저 통합 테스트
│     ├─ drizzle.config.ts · nest-cli.json   ✅
│     └─ vitest.config.ts · vitest.config.e2e.ts ✅
│
├─ packages/
│  └─ shared/                                # ★ SSOT: Zod 스키마 · 타입 · 상수 (tsc → ESM dist)
│     └─ src/
│        ├─ enums.ts                         ✅ ROLES, SURVEY_STATUSES, QUESTION_TYPES (DB pgEnum의 원천)
│        ├─ constants.ts                     ✅ SCALE_MIN/MAX, AUTH_COOKIE_NAME
│        ├─ errors.ts                        # ERROR_CODES, ERROR_MESSAGES, apiErrorSchema
│        └─ schemas/
│           ├─ stats.ts                      ✅ surveyStatsSchema (프로시저 결과 계약) + 테스트
│           └─ {common, auth, survey, response, summary}.ts
│
├─ docs/
│  ├─ PRD.md                                 ✅ 목표·요구사항 ID·범위(MVP/OUT)
│  ├─ SPEC.md                                ✅ 구현 기준: 상수·규칙·API·화면·Phase 완료 기준
│  ├─ DECISIONS.md                           ✅ 설계 결정 기록 (결정 — 이유 / 대안)
│  ├─ BACKEND_DESIGN.md                      ✅ 모듈·API 명세·비즈니스 규칙·참고 구현 차용
│  └─ FRONTEND_DESIGN.md                     ✅ 라우트·데이터 흐름·화면별 설계
├─ e2e/                                      ✅ Playwright (@survey/e2e): 역할 리다이렉트, 응답→결과, 잠긴 편집기, LLM 설정
├─ .github/workflows/ci.yml                  ✅ check + compose-e2e
├─ Dockerfile                                ✅ 멀티 타깃 (api / web) 하나의 파일
├─ docker-compose.yml                        ✅ db → migrate → api → web
├─ docker-compose.dev.yml                    ✅ 로컬 개발용 DB 포트(5433) 노출
├─ .env.example                              ✅
├─ .gitattributes                            ✅ * text=auto eol=lf  (Windows CRLF 방지)
├─ pnpm-workspace.yaml · turbo.json · tsconfig.base.json   ✅
├─ ARCHITECTURE.md · CLAUDE.md               ✅
└─ README.md
```

---

## 4. 데이터 모델

```mermaid
erDiagram
  users ||--o{ surveys : creates
  users ||--o{ responses : submits
  surveys ||--o{ questions : contains
  questions ||--o{ question_options : has
  surveys ||--o{ responses : receives
  responses ||--o{ answers : contains
  questions ||--o{ answers : answered_by
  question_options ||--o{ answers : chosen_in
  questions ||--o| text_summaries : summarized_in

  users {
    int id PK
    text email UK
    text password_hash
    text name
    role role "admin | respondent"
    int token_version "로그아웃 시 +1 → 기존 JWT 폐기"
  }
  surveys {
    int id PK
    text title
    text description
    survey_status status "draft | published | closed"
    int created_by FK
    timestamptz updated_at
  }
  questions {
    int id PK
    int survey_id FK
    question_type type "single_choice | multiple_choice | text | scale"
    text title
    bool required
    int position
  }
  question_options {
    int id PK
    int question_id FK
    text label
    int position
  }
  responses {
    int id PK
    int survey_id FK
    int user_id FK
    timestamptz submitted_at
  }
  answers {
    int id PK
    int response_id FK
    int question_id FK
    int option_id FK "선택형"
    text text_value "주관식"
    smallint scale_value "척도 1~5"
  }
  text_summaries {
    int question_id PK
    text summary
    text model
    int answer_count "생성 당시 응답 수 (캐시 무효화)"
  }
```

**제약과 인덱스**

- `responses UNIQUE(survey_id, user_id)`: 같은 사람이 두 번 응답하는 것을 DB에서 막습니다. 동시에 두 요청이 들어와도 막힙니다.
- `answers CHECK`: `option_id`, `text_value`, `scale_value` 중 정확히 하나만 채워야 합니다. `scale_value`는 1~5입니다.
- 다중 선택은 선택한 보기마다 `answers` 행이 하나씩 생깁니다. 그래야 집계가 `GROUP BY` 한 번으로 끝납니다.
- 인덱스: `answers(question_id)`, `answers(option_id)`, `responses(survey_id)`.
- **응답이 1건 이상인 설문**은 제목과 설명만 고칠 수 있고, 문항과 보기 구조는 잠급니다(api에서 409). 보기를 지우거나 바꾸면 기존 집계의 의미가 깨지기 때문입니다.

---

## 5. 인증·인가 흐름

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant W as web (Next.js)
  participant A as api (NestJS)
  participant D as PostgreSQL

  B->>W: POST /api/auth/login {email, password}
  W->>A: rewrite → POST /auth/login
  A->>A: ZodValidationPipe(loginSchema)
  A->>D: SELECT user / bcrypt.compare
  A->>A: JWT 서명 {sub, ver} (HS256, DB 쓰기 없음)
  A-->>B: Set-Cookie: evalur_token=JWT; HttpOnly; SameSite=Lax; Path=/

  B->>W: GET /admin/surveys (페이지)
  W->>A: GET /auth/me (Cookie 전달, 서버 컴포넌트)
  A-->>W: { role: 'respondent' }
  W-->>B: redirect /surveys  (화면 편의용 차단)

  B->>W: POST /api/admin/surveys (응답자가 직접 호출 시도)
  W->>A: rewrite
  A->>A: JwtAuthGuard(서명·exp 검증 → users 조회) → RolesGuard('admin')
  A-->>B: 403 Forbidden  (실제 보안 경계)
```

- JWT에는 `sub`(사용자 ID)와 `ver`(token_version)만 담습니다. 역할은 매 요청 `users`에서 읽으므로 역할 변경이 바로 반영되고, 로그아웃(`token_version += 1`)하면 그 사용자의 토큰이 모두 무효가 됩니다.
- 응답 제출에 쓰는 `user_id`는 요청 body가 아니라 `req.user`(검증된 토큰의 사용자)에서 가져옵니다.
- 응답자는 `published` 상태인 설문만 조회하고 제출할 수 있습니다. 그 외 상태는 404로 응답해 설문이 있는지 자체를 드러내지 않습니다.

| 엔드포인트 | 권한 |
| --- | --- |
| `POST /auth/login` | 공개 (`@Public`) |
| `POST /auth/logout`, `GET /auth/me` | 로그인 |
| `GET /surveys`, `GET /surveys/:id` | 로그인 (관리자는 미리보기) |
| `POST /surveys/:id/responses` | **respondent 전용** (관리자 응답이 집계에 섞이지 않게) |
| `GET/POST /admin/surveys`, `GET/PATCH /admin/surveys/:id`, `PUT /admin/surveys/:id/questions` | admin |
| `GET /admin/surveys/:id/stats` | admin (**sp_survey_stats**) |
| `GET /admin/questions/:id/text-answers`, `GET /admin/surveys/:id/summaries` | admin |
| `POST /admin/questions/:id/summary` | admin (LLM 키가 없으면 503 `LLM_DISABLED`) |

전체 요청·응답 스키마와 에러 코드는 [docs/BACKEND_DESIGN.md](docs/BACKEND_DESIGN.md)의 4장에 있습니다. Guard는 **전역으로 등록해 기본 차단**하고, 공개 라우트만 `@Public()`으로 엽니다.

---

## 6. 저장 프로시저: `sp_survey_stats`

### 6.1 왜 PROCEDURE + INOUT jsonb인가

PostgreSQL에는 서버 쪽 루틴이 두 종류 있습니다.

| | `FUNCTION` | `PROCEDURE` (PG 11+) |
| --- | --- | --- |
| 호출 | `SELECT fn(...)` | `CALL sp(...)` |
| 결과 반환 | `RETURNS TABLE / SETOF`로 여러 행 | 결과 집합을 반환할 수 없음. `INOUT` 파라미터로 값 반환 |
| 트랜잭션 제어 | 불가 | 내부에서 `COMMIT/ROLLBACK` 가능 |

**`CREATE PROCEDURE`를 쓰고, 결과는 `INOUT p_result jsonb` 하나로 돌려줍니다.** 문항별로 구조가 다른 결과(보기 분포, 척도 평균, 주관식 개수)를 jsonb 하나에 담기에도 자연스럽습니다.

집계를 DB에서 하는 이유는 세 가지입니다.
- 모든 `answers` 행을 애플리케이션으로 가져오지 않아도 됩니다.
- 문항 수만큼 쿼리가 반복되는 N+1 문제가 없습니다.
- 응답이 0건인 보기도 `LEFT JOIN`으로 결과에 포함됩니다.

### 6.2 출력 계약 (SSOT, `packages/shared/src/schemas/stats.ts`)

```ts
export const optionStatSchema = z.object({
  optionId: z.number().int(),
  label: z.string(),
  count: z.number().int(),
  ratio: z.number(),            // 해당 문항 응답자 대비 % (다중 선택은 합이 100%를 넘을 수 있음)
});

export const questionStatSchema = z.object({
  questionId: z.number().int(),
  title: z.string(),
  type: questionTypeSchema,
  position: z.number().int(),
  answeredCount: z.number().int(),
  options: z.array(optionStatSchema).nullable(),          // single/multiple 문항
  scale: z.object({
    average: z.number().nullable(),
    distribution: z.array(z.object({ value: z.number().int(), count: z.number().int() })),
  }).nullable(),                                           // scale 문항
  textCount: z.number().int().nullable(),                  // text 문항 (원문은 별도 API)
});

export const surveyStatsSchema = z.object({
  surveyId: z.number().int(),
  totalResponses: z.number().int(),
  overallScaleAverage: z.number().nullable(),   // 모든 척도 응답의 가중 평균 (0003에서 추가)
  questions: z.array(questionStatSchema),
});
export type SurveyStats = z.infer<typeof surveyStatsSchema>;
```

### 6.3 SQL (`apps/api/drizzle/0001_sp_survey_stats.sql`)

> 현재 정의는 `0003_sp_survey_stats_overall_scale_average.sql`입니다. 아래 0001 정의에 설문 단위 `overallScaleAverage`(모든 척도 응답의 평균)만 더한 것입니다. 적용된 마이그레이션을 고치지 않고 새 마이그레이션에서 `CREATE OR REPLACE`로 다시 정의하는 규칙을 따랐습니다.

```sql
CREATE OR REPLACE PROCEDURE sp_survey_stats(
  IN    p_survey_id integer,
  INOUT p_result    jsonb DEFAULT NULL
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_total integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM surveys WHERE id = p_survey_id) THEN
    RAISE EXCEPTION 'survey % not found', p_survey_id
      USING ERRCODE = 'P0002';                         -- api에서 404로 변환
  END IF;

  SELECT count(*) INTO v_total
  FROM responses WHERE survey_id = p_survey_id;

  SELECT jsonb_build_object(
           'surveyId',       p_survey_id,
           'totalResponses', v_total,
           'questions',      COALESCE(jsonb_agg(q.stat ORDER BY q.position), '[]'::jsonb)
         )
  INTO p_result
  FROM (
    SELECT
      qu.position,
      jsonb_build_object(
        'questionId',    qu.id,
        'title',         qu.title,
        'type',          qu.type,
        'position',      qu.position,
        'answeredCount', ac.cnt,

        -- 선택형: 응답 0건인 보기도 포함 (LEFT JOIN + GROUP BY)
        'options', CASE WHEN qu.type IN ('single_choice', 'multiple_choice') THEN (
          SELECT COALESCE(jsonb_agg(jsonb_build_object(
                   'optionId', o.id,
                   'label',    o.label,
                   'count',    o.cnt,
                   'ratio',    CASE WHEN ac.cnt = 0 THEN 0
                                    ELSE round(o.cnt * 100.0 / ac.cnt, 1) END
                 ) ORDER BY o.position), '[]'::jsonb)
          FROM (
            SELECT op.id, op.label, op.position, count(a.id)::int AS cnt
            FROM question_options op
            LEFT JOIN answers a ON a.option_id = op.id
            WHERE op.question_id = qu.id
            GROUP BY op.id, op.label, op.position
          ) o
        ) END,

        -- 척도형: 평균 + 1~5 분포 (응답 0건인 점수도 포함)
        'scale', CASE WHEN qu.type = 'scale' THEN (
          SELECT jsonb_build_object(
                   'average', (SELECT round(avg(a.scale_value), 2)
                               FROM answers a WHERE a.question_id = qu.id),
                   'distribution', jsonb_agg(jsonb_build_object(
                                     'value', s.v, 'count', s.cnt) ORDER BY s.v)
                 )
          FROM (
            SELECT g.v, count(a.id)::int AS cnt
            FROM generate_series(1, 5) AS g(v)
            LEFT JOIN answers a ON a.question_id = qu.id AND a.scale_value = g.v
            GROUP BY g.v
          ) s
        ) END,

        -- 주관식: 개수만 (원문은 GET /admin/questions/:id/answers, LLM 요약은 summaries 모듈)
        'textCount', CASE WHEN qu.type = 'text' THEN (
          SELECT count(*)::int FROM answers a
          WHERE a.question_id = qu.id AND a.text_value IS NOT NULL
        ) END
      ) AS stat
    FROM questions qu
    -- 문항별 실제 응답자 수 (다중 선택은 한 응답에 행이 여러 개라 DISTINCT)
    CROSS JOIN LATERAL (
      SELECT count(DISTINCT a.response_id)::int AS cnt
      FROM answers a WHERE a.question_id = qu.id
    ) ac
    WHERE qu.survey_id = p_survey_id
  ) q;
END;
$$;
```

**설계 포인트**

- **비율의 분모**는 설문 전체 응답 수가 아니라 `answeredCount`(그 문항에 실제로 답한 응답 수)입니다. 선택 문항을 건너뛴 응답이 있으면 전체 응답 수 기준 비율은 실제보다 작게 나오기 때문입니다.
- 다중 선택은 한 응답에 `answers` 행이 여러 개이므로 응답자 수를 `count(DISTINCT response_id)`로 셉니다. 보기 비율의 합은 100%를 넘을 수 있으며 정상입니다.
- `jsonb_agg`는 대상 행이 0개면 `NULL`을 반환하므로 `COALESCE(..., '[]')`로 감쌉니다. 그래야 문항이 없는 설문에서도 계약을 지킵니다.
- `count(*)`는 `bigint`를 반환하고, node-postgres는 bigint를 문자열로 바꿉니다. 그래서 `::int`로 캐스팅해 JSON에 숫자로 넣습니다.
- 설문이 없으면 `RAISE ... ERRCODE 'P0002'`로 에러를 냅니다. api가 이 SQLSTATE를 보고 404로 변환합니다.

### 6.4 호출 (`apps/api/src/modules/stats/stats.repository.ts`)

```ts
import { sql } from 'drizzle-orm';
import { surveyStatsSchema, type SurveyStats } from '@survey/shared';

async getSurveyStats(surveyId: number): Promise<SurveyStats> {
  // CALL에서 INOUT 파라미터는 결과 행 하나(컬럼명 = 파라미터명)로 돌아온다.
  const result = await this.db.execute<{ p_result: unknown }>(
    sql`CALL sp_survey_stats(${surveyId}::int, NULL)`,   // 파라미터 바인딩 → SQL 인젝션 불가
  );
  return surveyStatsSchema.parse(result.rows[0].p_result); // DB 결과도 계약으로 확인
}
```

- `surveyId`는 컨트롤러에서 `ParseIntPipe`(또는 Zod `z.coerce.number().int().positive()`)로 먼저 검증합니다.
- 프로시저 결과를 `surveyStatsSchema.parse`로 확인하므로, SQL을 바꾸다 형태가 틀어지면 런타임과 테스트에서 바로 드러납니다.

### 6.5 마이그레이션으로 관리

```bash
pnpm --filter @survey/api exec drizzle-kit generate --custom --name=sp_survey_stats
# 생성된 빈 SQL 파일에 6.3 내용을 작성
```

- `CREATE OR REPLACE`를 쓰므로 프로시저를 수정할 때는 새 custom 마이그레이션에 전체 정의를 다시 넣습니다. 이전 마이그레이션 파일은 고치지 않습니다.
- `migrate` 서비스가 시작할 때 테이블과 프로시저를 같은 순서로 적용합니다.

### 6.6 테스트 (`apps/api/test/stats.procedure.spec.ts`)

실제 Postgres에서 다음 경우를 확인합니다.
1. 응답이 0건인 설문: `totalResponses = 0`, 모든 보기 `count = 0`, `ratio = 0`
2. 응답 0건인 보기가 결과에서 빠지지 않는지
3. 다중 선택: `answeredCount`는 응답자 수이고, 비율의 합은 100%를 넘을 수 있는지
4. 척도: 평균 반올림, 1~5 분포가 모두 있는지
5. 없는 설문 ID: SQLSTATE `P0002` → HTTP 404

---

## 7. 프론트엔드 (Astryx)

- **설정**: 미리 빌드된 CSS를 쓰는 Plain CSS 방식입니다. StyleX 컴파일러 플러그인이 필요 없어 Next.js와 Docker 빌드가 단순합니다.
  ```css
  /* apps/web/src/app/globals.css */
  @import '@astryxdesign/core/reset.css';
  @import '@astryxdesign/core/astryx.css';
  ```
  테마는 `astryx theme add neutral`로 생성한 `astryx-themes.ts`를 루트 `<Theme>`에 넘깁니다. `LinkProvider`에 `next/link`를 연결합니다.
- **화면별 출발 템플릿**

  | 화면 | 템플릿 / 주요 컴포넌트 |
  | --- | --- |
  | 로그인 | `login` 템플릿, `TextInput`, `Button`, `Banner`(에러) |
  | 앱 셸 | `AppShell` + `SideNav` (역할별 메뉴: 응답자 “설문”, 관리자 “설문 관리”) |
  | 관리자 설문 목록 | `Table`, `Badge`(status), `Toolbar` |
  | 설문 생성·수정 | `contact-form` / `form-two-column` 템플릿 → `TextInput`, `TextArea`, `Selector`, `Switch`, `IconButton`(문항 추가·삭제·이동) |
  | 응답 화면 | `RadioList`, `CheckboxList`, `TextArea`, `SegmentedControl`(척도 1~5) |
  | 집계 화면 | `dashboard` 템플릿 → `Card`, `ProgressBar`(보기별 비율), `MetadataList`(응답 수·평균), `Markdown` 없이 `Text`로 LLM 요약 |
  | 빈 상태 / 에러 | `EmptyState`, `Banner`, `Toast` |

- 차트 라이브러리 없이 `ProgressBar`로 보기별 분포를 표시합니다. 의존성이 하나 줄고 테마 토큰을 그대로 따릅니다.
- 원시 `<div>/<span>`, 하드코딩한 `#hex/px`, 별도 `.css`는 쓰지 않습니다. `Stack`, `HStack`, `Grid`, 토큰으로 대신합니다.

---

## 8. 실행 구성 (Docker)

```mermaid
flowchart LR
  db["db<br/>postgres:16-alpine<br/>healthcheck: pg_isready"]
  migrate["migrate<br/>(api 이미지, one-shot)<br/>node dist/scripts/migrate.js<br/>&& node dist/scripts/seed.js"]
  api["api<br/>node dist/main.js"]
  web["web<br/>node server.js (standalone)"]

  db -- service_healthy --> migrate
  migrate -- service_completed_successfully --> api
  api -- service_healthy (/health) --> web
```

| 서비스 | 외부 포트 | 설명 |
| --- | --- | --- |
| `db` | 없음 | 사용자 PC의 로컬 Postgres(5432)와 충돌을 피함. 볼륨 `pgdata` |
| `migrate` | 없음 | 마이그레이션(테이블과 프로시저)과 시드 실행 후 종료 |
| `api` | 없음 | 내부 네트워크에서만 접근 |
| `web` | `3000` | 사용자 진입점 |

- **Dockerfile**: 루트에 하나만 두고 `api`와 `web` 두 타깃으로 나눈 멀티 스테이지 빌드입니다.
  - `deps` 스테이지는 package.json과 lockfile만 복사해 설치합니다. 소스를 바꿔도 의존성 레이어 캐시를 재사용합니다.
  - api는 `pnpm deploy --prod`로 운영 의존성만 담고, web은 Next.js `standalone` 출력만 복사합니다.
  - 런타임 이미지는 non-root `node` 사용자로 실행하고, 각 이미지에 `HEALTHCHECK`가 있습니다.
  - 주의: Turborepo 2는 선언하지 않은 환경변수를 태스크에 넘기지 않습니다(strict env). 빌드 시점에 필요한 `API_INTERNAL_URL`은 `turbo.json`의 `build.env`에 선언해 두었습니다.
- **시드는 여러 번 실행해도 결과가 같습니다.** `INSERT ... ON CONFLICT (email) DO NOTHING`을 쓰므로 `docker compose up`을 반복해도 안전합니다.
- **Windows 호환**
  - 시작 스크립트는 `.sh`가 아니라 Node로 작성합니다. 줄바꿈 CRLF 문제를 원천 차단합니다.
  - `.gitattributes`에 `* text=auto eol=lf`를 넣습니다.
  - 소스 코드를 bind mount하지 않습니다.
  - `.env.example`은 복사만 하면 동작하는 개발용 기본값을 가집니다.

---

## 9. CI (`.github/workflows/ci.yml`)

```text
on: push(main), pull_request
jobs:
  check:        pnpm install --frozen-lockfile → lint → typecheck → test → test:e2e → build
                services: postgres:16-alpine (TEST_DATABASE_URL=…/evalur_test, globalSetup 이 생성·마이그레이션)
  compose-e2e:  cp .env.example .env → docker compose up -d --build --wait (README 실행 방법, LLM 키 없음)
                → playwright install chromium → pnpm test:ui (e2e/ 13개 시나리오) → 실패 시 compose logs·리포트 업로드
```

---

## 10. 보안 체크리스트

| 항목 | 대응 위치 |
| --- | --- |
| 입력값 검증 | api `ZodValidationPipe` + shared 스키마. web 폼도 같은 스키마 사용 |
| SQL 인젝션 | Drizzle 쿼리 빌더와 `sql` 템플릿 바인딩. 문자열 연결 금지 |
| XSS | React 이스케이프. `dangerouslySetInnerHTML` 금지. LLM 요약은 일반 텍스트로만 렌더링 |
| 권한 확인 | `JwtAuthGuard` + `RolesGuard`. 응답 소유자는 `req.user`에서 가져옴 |
| CSRF | `SameSite=Lax` 쿠키, 같은 출처(rewrite), 변경 요청은 POST/PUT만 허용 |
| 비밀정보 분리 | `.env`(gitignore), `.env.example`. LLM 키는 api 컨테이너에만 주입 |
| 헤더 | api에 `helmet` 적용. 로그인 실패 메시지는 하나로 통일(계정 존재 여부 숨김) |
