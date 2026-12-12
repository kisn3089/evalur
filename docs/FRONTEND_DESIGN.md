# Frontend Design (apps/web)

Next.js 16 App Router + React 19 + Astryx 0.7. **프론트엔드는 이 앱 하나**이고, 관리자와 응답자는 같은 앱 셸 안에서 역할별 메뉴로 나뉩니다. 화면 경로·Phase는 [SPEC.md](SPEC.md)가 기준이고, API 계약은 [BACKEND_DESIGN.md](BACKEND_DESIGN.md)의 4장과 `@survey/shared`를 따릅니다.

---

## 1. 설계 원칙

| 원칙 | 구체화 |
| --- | --- |
| **권한은 서버가 결정하고, 화면은 그 결과를 반영** | 화면의 리다이렉트와 메뉴 숨김은 사용성을 위한 것입니다. 관리자 기능을 실제로 막는 곳은 api의 Guard입니다. 응답자가 `/admin/*`에 직접 접근하면 화면에서도 막고(리다이렉트), API 호출도 403이 됩니다. |
| **읽기는 서버 컴포넌트, 쓰기는 클라이언트에서 `/api` 호출** | 조회는 RSC에서 api를 직접 호출해 첫 화면에 데이터가 바로 보이게 합니다. 변경은 브라우저에서 `/api/*`(rewrite)를 호출한 뒤 `router.refresh()`로 다시 조회합니다. 인증 쿠키(JWT, httpOnly)는 브라우저와 api 사이에서만 오가므로 Next 서버에서 쿠키를 다시 쓸 필요가 없습니다. |
| **스키마를 다시 정의하지 않음** | 폼 검증, API 응답 파싱, 타입 모두 `@survey/shared`를 씁니다. 폼 라이브러리 없이 `schema.safeParse()` 결과를 필드 에러로 매핑합니다. |
| **Astryx 규칙** | 화면은 템플릿에서 시작합니다. 원시 `<div>/<span>`, hex/px 값, 별도 CSS를 쓰지 않습니다. 상태 표시는 `Token`이나 `StatusDot`으로 하고 `Badge`는 숫자에만 씁니다. 밀도 높은 데이터는 `Table`이나 `List`로 보여줍니다. |
| **추가 의존성 최소화** | 차트, 폼, 상태관리 라이브러리를 넣지 않습니다. 분포는 `ProgressBar`, 폼은 `useReducer`, 서버 상태는 RSC와 `router.refresh()`로 처리합니다. |

---

## 2. 라우트 맵과 접근 제어

| URL | 파일 | 대상 | 템플릿 |
| --- | --- | --- | --- |
| `/login` | `app/login/page.tsx` | 비로그인 | `login-card` |
| `/` | `app/page.tsx` | 로그인 | 역할에 따라 리다이렉트만 함 (admin → `/admin/surveys`, respondent → `/surveys`) |
| `/surveys` | `app/(app)/surveys/page.tsx` | 로그인 | `table` (응답자 설문 목록) |
| `/surveys/[id]` | `app/(app)/surveys/[id]/page.tsx` | 로그인 (관리자는 미리보기) | `contact-form` |
| `/admin/surveys` | `app/(app)/admin/surveys/page.tsx` | admin | `table` |
| `/admin/surveys/new` | `app/(app)/admin/surveys/new/page.tsx` | admin | `form-two-column` |
| `/admin/surveys/[id]/edit` | `app/(app)/admin/surveys/[id]/edit/page.tsx` | admin | `form-two-column` |
| `/admin/surveys/[id]/results` | `app/(app)/admin/surveys/[id]/results/page.tsx` | admin | `dashboard` |

### 접근 제어는 3단계

```text
요청 ─▶ ① src/proxy.ts            인증 쿠키(evalur_token)가 없으면 /login?next=<path> 로 (서명 검증·DB 조회 없이 쿠키 유무만 확인. JWT_SECRET은 api에만 있음)
     ─▶ ② (app)/layout.tsx        getSession() = GET /auth/me
                                  401 → /login, 성공하면 SessionUser를 셸(메뉴)에 전달
     ─▶ ③ (app)/admin/layout.tsx  session.role !== 'admin' → redirect('/surveys')
     ─▶ ④ api Guard (최종 판단)   화면을 거치지 않고 API를 직접 호출해도 401/403
```

- `proxy.ts`의 matcher는 `/api/*`, `/_next/*`, `/health`, 정적 파일을 제외합니다. `/login`은 proxy에서 쿠키 유무로 판단하지 **않습니다.** 만료된 쿠키가 남아 있으면 `/login` → `/` → 401 → `/login`으로 무한 리다이렉트가 생기기 때문입니다. 대신 `/login` 서버 컴포넌트가 `/auth/me`를 호출해, 토큰이 유효할 때만 역할별 기본 경로로 보냅니다.
- `getSession()`은 React `cache()`로 감싸 한 요청 안에서 `/auth/me`를 한 번만 호출합니다.
- 오래된 쿠키(만료·폐기된 토큰)는 ②에서 401이 나오므로 로그인 화면으로 이동합니다.

---

## 3. 데이터 흐름

```mermaid
sequenceDiagram
  participant B as Browser (Client Component)
  participant N as Next server (RSC)
  participant A as api

  Note over N,A: 읽기
  N->>A: serverApi.get('/admin/surveys/3/stats')<br/>cookie 헤더 전달, cache: 'no-store'
  A-->>N: JSON
  N->>N: surveyStatsSchema.parse(json)
  N-->>B: 렌더링된 HTML / RSC payload

  Note over B,A: 쓰기
  B->>A: fetch('/api/admin/surveys/3', PATCH)  (rewrite, 쿠키 자동 포함)
  A-->>B: 200 | ApiError {code, message, details}
  B->>B: 성공하면 toast + router.refresh() / 실패하면 code별 처리
```

### 3.1 `lib/api/server.ts` (서버 전용, `import 'server-only'`)

```ts
export async function serverApi<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const cookieHeader = (await cookies()).toString();
  const res = await fetch(`${process.env.API_INTERNAL_URL}${path}`, {
    headers: { cookie: cookieHeader }, cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/');
  if (res.status === 404) notFound();
  if (!res.ok) throw new ApiRequestError(await parseApiError(res));
  return schema.parse(await res.json());          // 계약이 깨지면 바로 error.tsx로 이동
}
```

### 3.2 `lib/api/client.ts` (브라우저)

```ts
export async function clientApi<T>(path: string, init: { method; body? }, schema?: z.ZodType<T>):
  Promise<{ ok: true; data: T } | { ok: false; error: ApiError }>
```

- 예외를 던지지 않고 **결과 객체**를 반환합니다. 폼이 `error.code`와 `error.details`로 필드 에러, 배너, 토스트를 고르기 쉽게 하기 위해서입니다.
- 결과 처리는 다음과 같습니다.
  - `401`: `/login`으로 이동합니다.
  - `details`: 폼 필드 에러로 바꿉니다.
  - 그 외: `message`를 Toast나 Banner로 보여줍니다.

### 3.3 에러 메시지

- api의 `message`를 그대로 보여주는 것이 기본입니다.
- web은 `ERROR_CODES`별로 **행동**만 정합니다(`lib/api/error-actions.ts`).
  - `ALREADY_RESPONDED`: "이미 응답한 설문" 상태로 화면을 바꿉니다.
  - `SURVEY_LOCKED`: 빌더를 읽기 전용으로 바꾸고 Banner를 띄웁니다.
  - `LLM_DISABLED`: 요약 버튼을 끕니다.

---

## 4. 폴더 구조

```text
apps/web/src/
├─ proxy.ts                          # ① 쿠키 기반 1차 리다이렉트
├─ astryx-themes.ts                  # (생성 파일) neutral 테마
├─ app/
│  ├─ layout.tsx · providers.tsx     # Theme, LinkProvider(next/link), Toast 영역
│  ├─ globals.css                    # astryx reset/base
│  ├─ page.tsx                       # 역할별 리다이렉트
│  ├─ health/route.ts                # compose healthcheck
│  ├─ login/page.tsx                 # + _components/login-form.tsx (client)
│  └─ (app)/
│     ├─ layout.tsx                  # ② getSession → AppShell + SideNav(역할별 메뉴)
│     ├─ error.tsx · not-found.tsx
│     ├─ surveys/
│     │  ├─ page.tsx                 # 목록 (RSC)
│     │  └─ [id]/
│     │     ├─ page.tsx              # 상세 (RSC) → <RespondForm/>
│     │     └─ _components/respond-form.tsx (client)
│     └─ admin/
│        ├─ layout.tsx               # ③ role 체크
│        └─ surveys/
│           ├─ page.tsx              # 목록 (RSC)
│           ├─ new/page.tsx          # → <SurveyEditor mode="create"/>
│           ├─ [id]/edit/page.tsx    # → <SurveyEditor mode="edit" initial={…}/>
│           └─ [id]/results/
│              ├─ page.tsx           # stats + summaries (RSC, 병렬 fetch)
│              └─ _components/{question-stat-card, text-answers-panel, summary-panel}.tsx
├─ features/
│  ├─ survey-editor/
│  │  ├─ survey-editor.tsx           # client, form-two-column 프레임
│  │  ├─ editor-reducer.ts           # 순수 함수 (테스트 대상)
│  │  ├─ question-editor.tsx         # 문항 1개 (타입별 필드)
│  │  └─ to-request.ts               # 에디터 상태 → surveyCreateSchema 입력
│  └─ respond/
│     ├─ answer-field.tsx            # 타입별 입력 (RadioList / CheckboxList / TextArea / SegmentedControl)
│     └─ to-submit-body.ts           # 응답 상태 → responseSubmitSchema 입력 (순수 함수)
├─ components/
│  ├─ app-nav.tsx                    # SideNav 항목 (role 기반)
│  ├─ survey-status-token.tsx        # draft/published/closed → Token
│  └─ page-header.tsx
└─ lib/
   ├─ api/{server.ts, client.ts, errors.ts, error-actions.ts}
   ├─ session.ts                     # getSession = cache(() => serverApi('/auth/me', sessionUserSchema))
   └─ form/zod-issues.ts             # ZodError | ApiError.details → Record<path, string>
```

---

## 5. 화면별 설계

### 5.1 로그인 (`login-card`)

- **구성**: `Card` 안에 `Heading`, 이메일·비밀번호 `TextInput`, 오류 `Banner`, 제출 `Button`이 들어갑니다. 제출 중에는 `isLoading`을 켭니다.
- **검증**: 화면에서 먼저 `loginRequestSchema`로 형식을 확인하고, 그다음 `POST /api/auth/login`을 호출합니다.
- **성공**: `?next=`가 같은 사이트의 경로이면 그 경로로, 아니면 역할별 기본 경로로 `router.replace`한 뒤 `router.refresh()`를 실행합니다. `next`가 `/`로 시작하지 않거나 `//`로 시작하면 무시해 오픈 리다이렉트를 막습니다.
- **실패**: `INVALID_CREDENTIALS`이면 "이메일 또는 비밀번호가 올바르지 않습니다"를 Banner로 보여줍니다.
- **테스트 편의**: 개발 환경에서는 화면 아래 `Text`로 테스트 계정 안내를 보여줍니다.

### 5.2 앱 셸 (`(app)/layout.tsx`)

- **구성**: `AppShell` + `SideNav`이고, `SideNavHeading`에 서비스 이름을 둡니다. 우측 상단에는 사용자 이름, 역할 `Token`, 로그아웃 `Button`을 둡니다.
- **메뉴**: respondent는 "설문 참여"(`/surveys`) 하나입니다. admin은 "설문 관리"(`/admin/surveys`)와 "응답 화면 미리보기"(`/surveys`)입니다.
- **모바일**: `MobileNav`로 대응합니다.
- 메뉴 구성은 `components/app-nav.tsx` 한 곳에서 `role`을 보고 정합니다. 메뉴를 숨기는 것은 편의 기능일 뿐입니다.

### 5.3 응답자: 설문 목록 (`table`)

- **구성**: `Table`. 열은 제목, 설명(한 줄로 자름), 문항 수, 상태입니다. 상태는 `Token`으로 "참여 가능" 또는 "응답 완료"를 표시합니다.
- **행 동작**: `Button href="/surveys/{id}"`입니다. 라벨은 응답하지 않았으면 "응답하기", 응답했으면 "응답 완료"이고 응답 완료면 비활성화합니다.
- **빈 상태**: `EmptyState`에 "참여할 수 있는 설문이 없습니다"를 보여줍니다.
- **페이지네이션**: 관리자 목록(5.5)과 같습니다.

### 5.4 응답자: 설문 응답 (`contact-form`)

- **구성**: 제목과 설명 아래로 문항을 차례로 보여주고(`FormLayout`, `Field`, `FieldLabel`, 필수 표시) 맨 아래에 제출 `Button`을 둡니다.
- **타입별 입력 (`answer-field.tsx`)**

  | type | 컴포넌트 | 상태 값 |
  |---|---|---|
  | `single_choice` | `RadioList` + `RadioListItem` | `optionId \| null` |
  | `multiple_choice` | `CheckboxList` + `CheckboxListItem` | `optionId[]` |
  | `text` | `TextArea` (글자 수 표시, 최대 2000) | `string` |
  | `scale` | `SegmentedControl` (1~5, 양 끝에 라벨 `Text`) | `number \| null` |

- **제출 흐름**
  1. `toSubmitBody(questions, state)`로 요청 body를 만듭니다. 비어 있는 선택 문항은 빼고, `required`인 문항이 비어 있으면 화면에서 먼저 에러로 표시합니다.
  2. `responseSubmitSchema.safeParse`를 실행합니다.
  3. `POST /api/surveys/:id/responses`를 호출합니다.
  4. 성공하면 완료 화면(`EmptyState`, "응답이 제출되었습니다", 목록으로 이동 버튼)을 보여주고 `router.refresh()`를 실행합니다.
- **에러 처리**
  - `ALREADY_RESPONDED`: 완료 상태로 바꿉니다.
  - `SURVEY_NOT_OPEN`: Banner에 "마감된 설문입니다"를 표시합니다.
  - `INVALID_ANSWER`: `details["answers.<questionId>"]`를 해당 `FieldStatus`에 표시합니다.
- **이미 응답한 경우** (`hasResponded=true`): 폼 대신 완료 상태를 보여줍니다.
- **관리자 미리보기**: 화면 위에 `Banner`("미리보기 – 제출되지 않습니다")를 띄우고 제출 버튼을 비활성화합니다.

### 5.5 관리자: 설문 목록 (`table`)

- **페이지네이션**: 현재 페이지는 URL `?page=`에 두고 RSC가 읽어 `GET /admin/surveys?page=N`을 호출합니다(링크 공유·뒤로 가기 가능). 표 아래 `Pagination`(`getPageHref` + Next `Link`, 한 페이지 20건)을 두고, 전체가 한 페이지면 숨깁니다. 숫자가 아닌 `page`는 1로 보고, 마지막 페이지를 넘으면 마지막 페이지로 리다이렉트합니다. 계산은 `lib/pagination.ts`의 순수 함수입니다.
- **편집 어시스턴트의 설문 선택기**는 목록 API를 `pageSize=100`(상한)으로 한 번 호출해 최근 100개만 보여 줍니다.

- **툴바**: `Toolbar` 우측에 "새 설문" `Button`을 둡니다.
- **열**
  - 제목
  - 상태(`SurveyStatusToken`: draft는 "작성 중", published는 "진행 중", closed는 "마감")
  - 문항 수
  - 응답 수(`Badge`, 숫자)
  - 수정일(`Timestamp`)
  - 동작(`MoreMenu`: 수정, 결과 보기, 응답 화면 미리보기)
- **빈 상태**: `EmptyState`와 "첫 설문 만들기" 버튼을 보여줍니다.

### 5.6 관리자: 설문 생성·수정 (`form-two-column`)

**왼쪽(입력)**
- 메타: 제목 `TextInput`, 설명 `TextArea`
- 문항 목록: 문항마다 `Card` 하나를 둡니다(`question-editor.tsx`).
  - 상단 줄: 문항 유형 `Selector`, 필수 여부 `Switch`, 위/아래 이동과 삭제 `IconButton`
  - 문항 제목 `TextInput`
  - 선택형이면 보기 목록(`TextInput` + 삭제 `IconButton`)과 "보기 추가" 버튼
- 맨 아래 "문항 추가" `Button`

**오른쪽(맥락 패널, 스크롤해도 고정)**
- 상태 `SurveyStatusToken`과 상태 전환 버튼(발행, 마감, 다시 열기, 초안으로)
- `MetadataList`: 문항 수, 응답 수, 마지막 수정
- 잠금 안내 `Banner`: 응답이 있으면 "응답이 N건 있어 문항 구조를 수정할 수 없습니다. 제목·설명·상태만 변경할 수 있습니다."
- 저장 `Button`, 결과 보기 링크

**상태 관리 (`editor-reducer.ts`, 순수 함수)**

```ts
type EditorState = {
  meta: { title: string; description: string };
  questions: Array<{ key: string /* 클라이언트 키 */; type; title; required; options: { key; label }[] }>;
  dirty: { meta: boolean; structure: boolean };
};
type Action =
  | { type: 'meta/set'; field; value }
  | { type: 'question/add'; qType } | { type: 'question/remove'; key } | { type: 'question/move'; key; dir: -1 | 1 }
  | { type: 'question/set'; key; patch } | { type: 'question/changeType'; key; qType }   // 선택형 ↔ 비선택형: 보기 초기화 또는 기본 2개
  | { type: 'option/add' | 'option/remove' | 'option/set'; … };
```

**저장 흐름**
- **새 설문**: `surveyCreateSchema.safeParse(toRequest(state))`로 검증하고 `POST /api/admin/surveys`를 호출합니다. 성공하면 `/admin/surveys/{id}/edit`로 이동합니다.
- **수정**: 바뀐 부분만 보냅니다.
  - `dirty.meta`이면 `PATCH /admin/surveys/:id`
  - `dirty.structure`이고 잠기지 않았으면 `PUT /admin/surveys/:id/questions`
  - 둘 다 바뀌었으면 PATCH를 먼저 보냅니다. 구조 저장이 실패해도 메타는 저장된 상태로 남고, 이 사실을 Toast로 알립니다.
- **에러 위치 표시**: Zod issue의 `path`는 `questions.2.options.0.label` 같은 형태입니다. 이것을 `{questionKey, optionKey}`로 바꿔 해당 입력의 `status`에 표시합니다(`lib/form/zod-issues.ts`).
- **잠금**: `isLocked`이면 문항 영역의 모든 입력을 `isDisabled`로 막습니다. 서버의 409 `SURVEY_LOCKED`와 화면 상태가 같게 유지됩니다.
- **이탈 경고**: 저장하지 않은 변경이 있으면 `beforeunload`로 경고합니다.

### 5.7 관리자: 결과 집계 (`dashboard`)

- **데이터**: 서버 컴포넌트에서 `stats`와 `summaries`를 `Promise.all`로 함께 가져옵니다.
- **상단 지표(타일)**: 총 응답 수, 문항 수, 상태를 보여줍니다. 척도 문항이 있으면 척도 평균(모든 척도 문항 응답의 평균)도 보여줍니다.
- **문항별 카드 (`question-stat-card.tsx`)**: 모두 `Card` 안에 그립니다.

  | type | 표시 |
  |---|---|
  | 선택형 | 보기마다 `ProgressBar` 하나(`label`=보기 이름, `value`=ratio, `formatValue`로 `"N명 · xx.x%"`)를 둡니다. 다중 선택이면 "복수 응답, 합계가 100%를 넘을 수 있음"을 `InfoTip`으로 안내합니다. |
  | 척도 | `MetadataList`(평균 / 응답 수)와 점수 1~5별 `ProgressBar` |
  | 주관식 | 응답 수를 표시하고, `summary-panel`과 `text-answers-panel`을 둡니다. |

- **요약 패널 (`summary-panel.tsx`, client)**
  - `llmEnabled=false`: 버튼을 비활성화하고 `InfoTip`으로 "API 키가 등록된 LLM Provider가 없어 요약 기능이 꺼져 있습니다"와 설정 화면 링크를 보여줍니다.
  - 요약 아래에 실제로 응답한 Provider·모델을 `Text`로 표시합니다(fallback이 일어났는지 보이게).
  - 요약이 있으면 `Text`(일반 텍스트, 줄바꿈 유지)로 보여줍니다. `isStale`이면 "새 응답 N건이 있습니다"를 `Token`으로 표시하고 "다시 요약" 버튼을 둡니다.
  - 생성 중에는 `Spinner`를 보여줍니다. `LLM_FAILED`이면 Toast를 띄우고 기존 요약은 유지합니다.
- **원문 패널 (`text-answers-panel.tsx`, client)**
  - `Collapsible` 안에 `List`를 두고 처음 20건을 보여줍니다.
  - "더 보기"는 `nextCursor`로 다음 페이지를 불러옵니다.
- **응답 0건**: 카드마다 보기는 모두 0%로 그대로 보여주고, 상단에 `EmptyState`(작게)로 "아직 응답이 없습니다"를 안내합니다.

---

### 5.8 관리자: 설문 편집 어시스턴트 (`ai-chat`)

[ASSISTANT_DESIGN.md 7장](ASSISTANT_DESIGN.md#7-프론트엔드-채팅-화면)을 따릅니다. 브라우저는 `/api/admin/assistant/*`만 호출하고, 스트림은 `fetch` + `ReadableStream`으로 읽습니다(`EventSource`는 POST를 못 씀). 모델 출력은 `Text`로 일반 텍스트만 렌더링합니다.

## 6. 공통 UX 상태

| 상태 | 처리 |
| --- | --- |
| 로딩 (RSC) | 라우트별 `loading.tsx`에 `Skeleton` |
| 제출 중 | `Button isLoading`. 중복 클릭을 막지만, 중복 응답은 서버의 409로 최종 차단합니다. |
| 404 | `not-found.tsx`: `EmptyState`("설문을 찾을 수 없습니다") |
| 예기치 못한 오류 | `error.tsx`: `Banner`와 다시 시도 `Button` (`reset()`) |
| 성공 피드백 | `Toast` (저장됨, 발행됨, 요약 생성됨) |

---

## 7. 접근성과 보안

- 모든 입력은 `Field`와 `FieldLabel`로 라벨을 연결하고, 에러는 `FieldStatus`로 표시합니다(스크린리더가 읽음). 필수 문항은 라벨에 표시합니다.
- 키보드만으로 응답 제출과 문항 이동(위/아래 버튼)을 할 수 있어야 합니다.
- `dangerouslySetInnerHTML`과 `Markdown` 컴포넌트를 쓰지 않습니다. 주관식 원문과 LLM 요약은 모두 `Text` 자식(문자열)으로만 렌더링합니다.
- `NEXT_PUBLIC_*` 환경변수를 쓰지 않습니다. 비밀정보가 클라이언트 번들에 들어갈 경로를 원천 차단합니다.
- 로그인의 `next` 파라미터는 같은 사이트의 경로만 허용합니다.

---

## 8. 테스트 계획

| 종류 | 도구 | 대상 |
| --- | --- | --- |
| 단위 | Vitest | `editor-reducer`(문항 추가·이동·타입 변경 시 보기 처리), `toRequest`·`toSubmitBody`(shared 스키마를 통과하는지), `zod-issues` 경로 매핑, `next` 파라미터 검사 |
| E2E | Playwright (compose 환경) | ① respondent 로그인 후 `/admin/surveys` 접근 시 `/surveys`로 이동 ② respondent가 샘플 설문 응답 → admin 결과 화면에 응답 수 4 반영 ③ 잠긴 설문 편집 화면이 읽기 전용 ④ 관리자 설문 목록 `?page=` 이동과 범위 밖 페이지 리다이렉트 |

---

## 9. 구현 순서

1. `lib/api/*`, `lib/session.ts`, `proxy.ts`, 로그인 화면
2. `(app)/layout.tsx` 앱 셸, 역할별 메뉴, admin layout
3. 응답자 목록과 응답 폼(`answer-field`, `toSubmitBody`)
4. 관리자 목록과 설문 에디터(reducer, 잠금, 상태 전환)
5. 결과 대시보드(ProgressBar 분포, 요약·원문 패널)
6. 단위 테스트와 Playwright E2E
