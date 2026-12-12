# 설문 편집 어시스턴트 설계 (F-AST, 확장)

> 관리자가 채팅으로 **이미 만들어진 설문**을 고칩니다. 예: "id 4인 설문의 3번째 문항에서 3번 보기 지워줘", "id 2인 설문의 2번째 문항을 척도로 바꿔줘".
> 상수, 에러 코드, API 경로, Phase 완료 기준은 [SPEC.md](SPEC.md)의 값이 기준입니다. 이 문서는 정책과 모듈·화면 단위의 상세 설계입니다.
> 모델 출력 품질(프롬프트, 예시, 검증, 맥락 조립)은 [ASSISTANT_PROMPT.md](ASSISTANT_PROMPT.md)에 따로 정리합니다.

---

## 1. 목표와 범위

### 1.1 한 문장 요약

LLM은 관리자의 문장을 **정해진 편집 동작 목록(edit plan)**으로 바꾸어 **제안만** 합니다. 서버가 그 제안을 검증해 바뀔 내용을 계산하고, 관리자가 [적용]을 눌러야 저장됩니다.

### 1.2 왜 "생성"이 아니라 "수정"인가

| 생성(제외) | 수정(포함) |
| --- | --- |
| 문항 내용, 보기 구성, 척도 의미가 사내 정책·가이드·맥락에 따라 달라지는데, 이 맥락은 문서화돼 있지 않고 일관되지도 않음 | 대상(설문 id, 문항 번호, 보기 번호)과 동작(삭제, 유형 변경 등)이 문장 안에 **모두 드러남** |
| 결과가 맞는지 판단할 기준이 사람마다 다름 | 기대 결과가 하나로 정해져 **자동 검증이 가능**함 |
| 잘못 만들면 관리자가 전부 다시 읽어야 함 | 바뀌는 부분만 diff로 보여 주면 확인이 빠름 |

**문항 추가는 "수정"으로 다룹니다(8-④).** 관리자가 제목·유형·보기를 문장에 적으면("3번 뒤에 '추천 의향' 척도 문항 추가") 대상과 결과가 하나로 정해지고, P6 근거 검사가 모델이 문구를 지어내는 것을 막습니다. 문항 내용을 모델이 정해야 하는 요청("알아서 하나 만들어 줘")은 여전히 생성이라 거절합니다.

### 1.3 지원하는 일

| 구분 | 예 | 처리 |
| --- | --- | --- |
| 구조 변경 | 보기 삭제·이름 변경·추가, 문항 추가·삭제·제목 변경·필수 여부, 문항 유형 변경, 문항 순서 이동 | edit plan 제안 → 관리자 적용 |
| 메타 변경 | 설문 제목·설명 변경 | edit plan 제안 (잠긴 설문도 가능) |
| 구조 질문 | "4번 설문 2번 문항 보기가 뭐였지?" | 현재 구조로 답변만 함(`intent: info`) |

### 1.4 하지 않는 일 (PRD 5장 OUT에 추가)

| 하지 않음 | 이유 | 응답 |
| --- | --- | --- |
| 설문 생성 | 1.2. 문항 내용은 정책·맥락에 따라 달라짐 | `unsupported(create_survey)` |
| 문항 내용을 지어서 추가 ("알아서 하나 만들어 줘") | 1.2. 제목·유형·보기를 관리자가 적은 추가만 지원 | `unsupported(generate_text)` |
| 상태 전환(발행·마감·다시 열기) | 응답자에게 바로 영향을 주는 동작. 편집 화면의 확인 흐름을 유지 | `unsupported(status_change)` |
| 설문 삭제 | 기능 자체가 없음(PRD OUT) | `unsupported(delete_survey)` |
| 문구 창작·다듬기 ("더 공손하게 바꿔줘") | 새 문구는 관리자가 직접 적어야 함(P6 근거 검사) | `unsupported(generate_text)` |
| 한 메시지로 여러 설문 수정 | 대상이 둘 이상이면 diff 확인이 어려움 | `unsupported(multiple_surveys)` |
| 집계·응답 내용 질문 | 결과 화면과 요약 기능의 영역. 응답 원문을 이 기능의 프롬프트에 넣지 않음 | `unsupported(other)` |
| 대화 서버 저장·공유 | 새 테이블이 필요하고 MVP 범위를 넘음 | 대화는 브라우저 탭의 `sessionStorage`에만 유지 (7.2) |
| RAG(벡터 검색) | 필요한 맥락은 "설문 1개의 구조"로 작고, id로 정확히 조회됨 | [ASSISTANT_PROMPT.md 1장](ASSISTANT_PROMPT.md#1-rag-대신-프롬프트만으로-하는-이유) |

### 1.5 거절과 되묻기의 구분 (사용자 결정)

- **지원하지 않는 기능은 되묻지 않고 바로, 정중하게 거절합니다.** 문구는 서버 고정 문구이고 "죄송해요. ~은 지원되지 않는 기능입니다."로 시작합니다(4.3).
- **되묻기(`clarify`)는 지원하는 기능인데 정보가 모자랄 때만** 씁니다. 예: 문항 번호가 없음, 선택형으로 바꾸는데 보기 문구가 없음.
- "더 자연스럽게 바꿔줘"처럼 문구를 지어 달라는 요청은 지원하지 않는 기능이므로 거절입니다. 관리자가 문구를 직접 적어 다시 요청하면 그때는 처리합니다.

---

## 2. 전체 흐름

```text
[/admin/assistant 채팅]  "id 4인 설문의 3번째 문항에서 3번 보기 지워줘"
   │  POST /api/admin/assistant/messages   (SSE 응답, @Roles('admin'))
   ▼
① 대상 결정(결정적)   메시지 정규식 → 대화의 현재 대상 → 없으면 되묻기   (LLM 호출 없음)
② 맥락 조회           SurveysService.getDetail(4) → 번호 붙인 스냅샷 + 잠금·상태·제약
③ LLM 호출(스트림)    LlmService.stream()  출력 형식: <plan>JSON</plan><reply>설명</reply>
④ 계획 검증           </plan>이 도착하면 바로 L1~L5 검증 (ASSISTANT_PROMPT.md 5장)
     ├ 실패(형식·참조)  → 스트림 중단, 오류 목록을 붙여 1회 재시도
     ├ 실패(정책)      → 모델 문장 대신 서버 고정 문구를 보냄
     └ 통과            → <reply>를 text-delta로 흘려 보냄 + 서버가 계산한 diff(result)
⑤ 관리자 확인         채팅 안의 변경안 카드에서 바뀐 부분 확인 → [적용]
   │  POST /api/admin/assistant/apply  { surveyId, baseUpdatedAt, operations }
   ▼
⑥ 다시 검증하고 저장  같은 트랜잭션: 행 잠금 → updatedAt 비교 → 같은 검증 → SurveysService로 저장
```

핵심 원칙은 세 가지입니다.

1. **LLM은 제안만 합니다.** DB를 바꾸는 경로는 ⑥ 하나뿐이고, 사람이 버튼을 눌러야 실행됩니다.
2. **화면에 보이는 변경 내용은 모델의 문장이 아니라 서버가 계산한 diff입니다.** 모델이 "3번 보기를 지웠습니다"라고 써도 카드에는 실제로 바뀔 내용만 나옵니다.
3. **검증을 먼저 하고 말은 나중에 합니다.** 출력 순서를 `<plan>` → `<reply>`로 고정해서, 검증을 통과한 계획에 대한 설명만 사용자에게 흘려 보냅니다.

---

## 3. 편집 동작 (edit plan)

### 3.1 계획 스키마 (`packages/shared/src/schemas/assistant.ts`)

```ts
// 번호는 모두 1부터, "이번 요청을 받은 시점의 스냅샷" 기준 (3.3)
type EditOperation =
  | { op: 'meta.update'; title?: string; description?: string }
  | { op: 'question.add'; type: QuestionType; title: string; required?: boolean; options?: string[]; to?: number }
                                                                       // required 생략 = 필수, to 생략 = 맨 뒤, to = 결과 목록에서의 최종 위치
  | { op: 'question.update'; question: number; title?: string; required?: boolean }
  | { op: 'question.delete'; question: number }
  | { op: 'question.move'; question: number; to: number }             // to = 결과 목록에서의 최종 위치
  | { op: 'question.changeType'; question: number; to: QuestionType; options?: string[] }
  | { op: 'option.add'; question: number; label: string }              // 맨 뒤에 추가
  | { op: 'option.update'; question: number; option: number; label: string }
  | { op: 'option.delete'; question: number; option: number };

type EditPlan =
  | { intent: 'edit'; operations: EditOperation[] }                    // 1 ~ ASSISTANT_MAX_OPERATIONS개
  | { intent: 'clarify' }                                              // 질문은 reply에 적음
  | { intent: 'info' }                                                 // 구조에 대한 답변만
  | { intent: 'unsupported'; reason: UnsupportedReason };

type UnsupportedReason =
  | 'locked' | 'create_survey' | 'status_change'
  | 'delete_survey' | 'multiple_surveys' | 'generate_text' | 'other';
```

- `editPlanSchema`는 `z.discriminatedUnion('intent', …)`, `editOperationSchema`는 `z.discriminatedUnion('op', …)`입니다. 타입은 `z.infer`로만 만듭니다.
- 문자열 필드에는 기존 길이 제한(`QUESTION_TITLE_MAX`, `OPTION_LABEL_MAX` 등)을 그대로 씁니다.
- 문항과 보기를 **DB id가 아니라 번호로** 가리킵니다. 구조를 교체하면(SPEC 3.3) 문항을 DELETE한 뒤 다시 INSERT하므로 **저장할 때마다 id가 바뀝니다.** "3번째 문항"처럼 사람이 말하는 번호가 오히려 안정적입니다.

### 3.2 모델은 서버 API를 모르고, 서버는 출력 타입으로 분기한다

모델에게 서버 API나 함수 이름을 알려 주지 않고, 모델이 그것을 고르게 하지도 않습니다(tool use를 쓰지 않음). 모델이 정하는 것은 **`editPlanSchema`의 어느 갈래인지**뿐이고, 그 갈래에 따라 무엇을 실행할지는 서버 코드가 정합니다.

| 출력 타입 | 서버가 하는 일 | DB 변경 |
| --- | --- | --- |
| `intent: 'edit'` | `applyEditPlan()`이 `op`별 처리 함수로 분기 → diff 계산 → `result.plan`. 저장은 관리자가 apply를 눌렀을 때 `SurveysService.applyWithVersion()` | apply 때만 |
| `intent: 'clarify'`, `'info'` | 검증을 통과한 `<reply>`를 그대로 흘려 보냄 | 없음 |
| `intent: 'unsupported'` | 모델 `<reply>`를 버리고 `reason`별 서버 고정 문구(4.3)를 보냄 | 없음 |

| `op` | 처리 함수 (`edit-plan.ts`) | 결과에 반영되는 곳 |
| --- | --- | --- |
| `meta.update` | `applyMetaUpdate` | `surveyMetaUpdateSchema` → `updateMeta` 경로 |
| `question.add` / `update` / `delete` / `move` / `changeType` | `applyQuestionAdd` / `applyQuestionUpdate` / `applyQuestionDelete` / `applyQuestionMove` / `applyQuestionChangeType` | `surveyStructureSchema` → `replaceStructure` 경로 |
| `option.add` / `update` / `delete` | `applyOptionAdd` / `applyOptionUpdate` / `applyOptionDelete` | 같음 |

- 분기는 `switch (operation.op)`이고, `default`에서 `operation satisfies never`로 **모든 갈래를 처리했는지 컴파일러가 확인**합니다. 새 동작을 추가하면 스키마, 처리 함수, 프롬프트의 동작 목록, 예시를 함께 고쳐야 하고, 하나라도 빠지면 타입 검사나 `assistant-prompt.spec`이 실패합니다.
- 모델은 동작을 고를 수만 있고 실행 경로를 늘리지는 못합니다. 그래서 프롬프트 인젝션이 성공해도 할 수 있는 최대치는 "9종 동작 중 하나를 제안"이고, 그것도 관리자가 승인해야 저장됩니다.

### 3.3 적용 규칙 (`apps/api/src/modules/assistant/edit-plan.ts`, 순수 함수)

`applyEditPlan(snapshot, operations) → { ok: true; next; changes } | { ok: false; errors }`

1. **참조 해석**: 모든 번호를 먼저 **스냅샷 기준으로** 실제 문항·보기에 연결합니다. 그래서 "2번 문항 삭제하고 4번 문항 필수로"에서 4번은 삭제하기 전의 4번입니다. 범위를 벗어난 번호는 `REF_OUT_OF_RANGE`입니다.
2. **충돌 검사**(하나라도 있으면 실패)
   - 삭제할 문항이나 보기를 같은 계획에서 다시 수정하는 경우
   - 비선택형으로 바뀌는 문항에 `option.*`를 함께 요청하는 경우
   - 같은 문항에 `changeType`이 두 번 나오는 경우
   - `question.move`가 두 번 이상 나오거나, `question.move`와 `to`가 있는 `question.add`가 합쳐서 둘 이상인 경우(최종 위치의 의미가 모호해짐)
   - `question.add`: 선택형인데 보기 2개 미만(모델이 `clarify`하도록 오류 문장에 적음), 비선택형인데 보기 있음, `to`가 삭제·추가를 반영한 문항 수를 넘음
3. **적용 순서**: 수정(`update`, `changeType`, `option.update`, `option.add`) → 삭제 → 맨 뒤 추가(적힌 순서대로) → 위치를 정한 추가 → 이동(`to`는 삭제·추가를 모두 반영한 결과 목록에서의 위치). 새 문항은 스냅샷 번호가 없으므로 diff에 최종 위치(`to`)를 담고, 결과 오류는 "추가할 문항 「제목」: …"으로 알립니다.
4. **결과 검증**: 결과 구조는 `surveyStructureSchema`로, 메타는 `surveyMetaUpdateSchema`로 parse합니다. 보기 2~20개, 중복 보기, 문항 1~50개, 길이 제한을 편집 화면과 **같은 규칙**으로 검사합니다.
5. **diff 생성**: `changes[]`에 `{ kind, questionPosition, optionPosition?, before, after }`를 담습니다. 화면은 이 값만 보고 카드를 그립니다.

### 3.4 유형 변경 규칙

| 바꾸기 전 → 후 | 보기 | 처리 |
| --- | --- | --- |
| 단일 선택 ↔ 다중 선택 | 그대로 유지 | 바로 제안 |
| 선택형 → 척도·주관식 | **모두 사라짐** | 제안. diff 카드에 "보기 N개가 삭제됩니다" 경고(`Banner` warning) |
| 척도 ↔ 주관식 | 없음 | 바로 제안 |
| 척도·주관식 → 선택형 | 보기 2개 이상 필요 | 사용자가 보기 문구를 적었으면 `options`로 받음. 없으면 **모델이 보기를 지어내지 않고** `clarify`로 되물음 |

---

## 4. 정책 (까다로운 경우)

번호는 SPEC 3.8의 규칙 번호와 같습니다. **정책 위반은 모델에게 다시 시키지 않고 서버의 고정 문구로 답합니다.** 모델이 정책을 "설명"하다 틀리게 말하는 일을 막기 위해서입니다.

| # | 경우 | 규칙 | 판정 위치 | 사용자에게 보이는 것 |
| --- | --- | --- | --- | --- |
| P1 | **잠긴 설문**(응답 ≥ 1)의 구조 변경 | 모델은 `unsupported(locked)`로 답함. 그래도 `meta.update` 외의 동작이 하나라도 있으면 서버가 계획 전체를 거절 | 프롬프트, 스트림 L4, apply | "죄송해요. 설문 #4에는 응답이 3건 있어 문항 구조를 바꿀 수 없습니다. 제목과 설명은 바꿀 수 있어요." |
| P2 | 선택형 → 척도·주관식 | 허용. 사라지는 보기를 diff에 경고로 표시 | diff | 경고 Banner |
| P3 | 척도·주관식 → 선택형, 보기를 말하지 않음 | 지원하는 기능이므로 모델은 `clarify`. 보기를 지어내면 P6에 걸림 | 프롬프트, L4 | "어떤 보기를 넣을지 2개 이상 알려 주세요." |
| P4 | 보기를 지워서 2개 미만이 됨 | 거절하고 대안 안내 | L5 | "선택형 문항은 보기가 2개 이상이어야 합니다. 문항을 삭제하거나 유형을 바꿔 보세요." |
| P5 | 범위를 벗어난 번호, 모호한 지시 | 형식·참조 오류는 1회 재시도. 그래도 실패하면 되물음 | L3 | "4번 설문에는 문항이 3개뿐입니다. 몇 번 문항인가요?" |
| P6 | **새 문구 근거 검사** | 새로 들어가는 문자열(제목, 설명, 보기, 유형 변경 시 보기, 추가하는 문항의 제목·보기)은 **현재 사용자 메시지 안에 그대로 있어야** 함. 문구를 지어 달라는 요청은 모델이 `unsupported(generate_text)`로 답함 | 프롬프트, L4 | 재시도하지 않고 거절: "죄송해요. 문구를 새로 짓거나 다듬는 기능은 지원되지 않습니다. 바꿀 문구를 직접 적어 주시면 그대로 반영할게요." |
| P7 | 여러 동작을 한 번에 | 최대 `ASSISTANT_MAX_OPERATIONS`개. 번호는 모두 스냅샷 기준(3.3) | L2, L3 | diff에 모두 표시 |
| P8 | 대상 설문을 알 수 없음 | LLM을 호출하지 않고 되물음 + 최근 설문 목록 제안 | ① 대상 결정 | "어느 설문인가요? 예: id 4" + 최근 설문 5개 |
| P9 | 한 메시지에 설문 id가 둘 이상 | LLM을 호출하지 않고 거절 | ① 대상 결정 | "죄송해요. 한 번에 여러 설문을 고치는 기능은 지원되지 않습니다. 설문 하나씩 요청해 주세요." |
| P10 | 제안 이후 설문이 바뀜(다른 탭, 다른 관리자, 새 응답) | apply에서 `updatedAt`이 다르면 `409 SURVEY_CHANGED`. 새 응답으로 잠겼으면 `409 SURVEY_LOCKED` | apply | "설문이 그 사이 바뀌었습니다. 다시 요청해 주세요." |
| P11 | 범위 밖 요청(1.4) | 되묻지 않고 `unsupported(reason)`. 문구는 reason별 서버 고정 문구(4.3) | L2 이후 | 정중한 거절 + 할 수 있는 다른 방법 한 문장 |
| P12 | 설문 문구 속 지시문 (프롬프트 인젝션) | 스냅샷 텍스트는 구분자로 감싸고 이스케이프. 지시로 따르지 않도록 시스템 프롬프트에 명시 | 프롬프트 | – |
| P14 | 문항 추가인데 제목·유형이 없거나, 선택형인데 보기가 2개 미만 | 지원하는 기능이므로 모델은 `clarify`. 지어내면 P6에 걸림 | 프롬프트, L3, L4 | "추가할 문항의 제목을 그대로 적어 주세요. 유형도 함께 알려 주세요." |
| P13 | 상태(draft/published/closed) | 구조 변경 가능 여부는 **응답 수만으로** 판단(SPEC 3.3과 같음). 상태는 맥락으로만 전달 | – | – |

### 4.1 대상 결정 규칙 (`target-resolver.ts`, 순수 함수)

LLM에게 대상 설문을 고르게 하지 않습니다. 잘못 고르면 다른 설문을 고치게 되고, 이 결정은 정규식으로 충분합니다.

1. 메시지에서 설문 id를 찾습니다: `/(?:id|ID|아이디)\s*[:=]?\s*(\d+)/g`, `/(\d+)\s*번\s*설문/g`. 서로 다른 id가 2개 이상이면 P9입니다.
2. 찾은 id가 없으면 요청 body의 `surveyId`(대화의 현재 대상)를 씁니다.
3. 그것도 없으면 P8입니다.
4. 메시지의 id가 현재 대상과 다르면 **메시지가 우선**합니다. 대상이 바뀐 사실은 `context` 이벤트로 알리고, 화면에 시스템 메시지로 표시합니다.
5. 없는 id는 스트림을 열기 전에 `404 NOT_FOUND`입니다.

### 4.2 동시성

- 스트림의 `result` 이벤트는 스냅샷의 `updatedAt`을 `baseUpdatedAt`으로 함께 보냅니다. apply는 이 값을 그대로 돌려받습니다.
- apply 트랜잭션: `lockSurvey`(FOR UPDATE) → 잠근 행의 `updatedAt`과 `baseUpdatedAt`을 시각으로 비교 → 잠금 확인(P1) → `applyEditPlan`을 **현재 구조에** 다시 실행 → 저장.
- 정밀도: DB에는 생성 시 µs(`defaultNow()`), 수정 시 ms(JS `Date`)로 저장됩니다. SQL에서 ISO 문자열과 비교하면 새 설문이 항상 불일치하지만, **비교를 JS에서 하면** 양쪽 모두 pg 드라이버가 같은 방식으로 ms `Date`로 읽은 값이라 같은 시점이면 같습니다(8-② 구현 결정, e2e로 확인). 그래서 `date_trunc`는 쓰지 않습니다.
- apply는 클라이언트가 보낸 `operations`를 믿지 않고 **처음부터 다시 검증**합니다. 스트림에서 검증했다는 사실은 apply의 근거가 되지 않습니다.

### 4.3 거절 문구 (`policy-messages.ts`)

모델의 `<reply>`가 아니라 아래 문구를 그대로 보냅니다. `{…}`는 서버가 채웁니다.

| reason | 문구 |
| --- | --- |
| `locked` | 죄송해요. 설문 #{id}에는 응답이 {n}건 있어 문항 구조를 바꿀 수 없습니다. 제목과 설명은 바꿀 수 있어요. |
| `create_survey` | 죄송해요. 설문을 새로 만드는 기능은 지원되지 않습니다. 설문 관리 화면에서 만들어 주세요. |
| `status_change` | 죄송해요. 발행·마감 같은 상태 변경은 지원되지 않습니다. 설문 편집 화면에서 바꿔 주세요. |
| `delete_survey` | 죄송해요. 설문 삭제는 지원되지 않는 기능입니다. |
| `multiple_surveys` | 죄송해요. 한 번에 여러 설문을 고치는 기능은 지원되지 않습니다. 설문 하나씩 요청해 주세요. |
| `generate_text` | 죄송해요. 문구를 새로 짓거나 다듬는 기능은 지원되지 않습니다. 바꿀 문구를 직접 적어 주시면 그대로 반영할게요. |
| `other` | 죄송해요. 지원되지 않는 기능입니다. 설문의 문항·보기 수정을 도와드릴 수 있어요. |

---

## 5. API와 스트림 프로토콜

### 5.1 엔드포인트 (SPEC 5장에 추가)

| Method | Path | 권한 | 요청 | 응답 |
| --- | --- | --- | --- | --- |
| POST | `/admin/assistant/messages` | A | `assistantMessageRequestSchema` `{ message, surveyId: number \| null, history: Turn[] }` | `text/event-stream` (5.2) |
| POST | `/admin/assistant/apply` | A | `assistantApplyRequestSchema` `{ surveyId, baseUpdatedAt, operations }` | `adminSurveyDetailSchema` |

- 활성 여부는 새 API를 만들지 않고 기존 `GET /admin/settings/llm`의 `activeOrder.length > 0`으로 판단합니다.
- 대상 선택 목록은 기존 `GET /admin/surveys`를 씁니다.
- `history`는 마지막 종료 구분선(7.2) 뒤의 최근 `ASSISTANT_HISTORY_MAX`개 턴의 **텍스트만** 담습니다(턴마다 `ASSISTANT_MESSAGE_MAX`자 이하). 서버는 history의 내용을 구조 정보로 믿지 않고, 매번 스냅샷을 새로 조회합니다.

### 5.2 SSE 이벤트 (`assistantStreamEventSchema`, `type`으로 구분)

| type | 데이터 | 언제 |
| --- | --- | --- |
| `context` | `{ survey: { id, title, status, isLocked, responseCount, updatedAt } }` | 대상을 정하고 스냅샷을 조회한 직후 (LLM을 부르는 턴의 첫 이벤트) |
| `status` | `{ step: 'planning' \| 'validating' \| 'retrying', attempt }` | 단계가 바뀔 때. 화면은 `ChatToolCalls`로 표시 |
| `text-delta` | `{ delta }` | 검증을 통과한 뒤 `<reply>` 본문, 또는 서버 고정 문구 |
| `result` | `{ intent, plan?: { surveyId, baseUpdatedAt, operations, changes, warnings } }` | 텍스트가 끝난 뒤 한 번 |
| `error` | `{ code, message }` (`apiErrorSchema`의 부분) | 스트림을 연 뒤에 생긴 오류 |
| `done` | `{ provider, model }` | 마지막 이벤트 |

- LLM을 부르지 않는 턴(대상 없음 P8, 여러 설문 P9)은 `text-delta` → `result` → `done(provider: null)`만 보냅니다.
- 형식: 이벤트마다 `data: <JSON>\n\n` 한 줄입니다. SSE의 `event:` 필드는 쓰지 않고 `type` 하나로 구분합니다(파싱 경로를 하나로 유지). 15초마다 주석 줄 `: ping\n\n`을 보냅니다.
- **헤더를 보내기 전의 오류는 일반 HTTP 에러**(401, 403, 400, 404, `503 LLM_DISABLED`)이고, 헤더를 보낸 뒤의 오류는 `error` 이벤트입니다. 그래서 키가 없을 때는 지금처럼 JSON `503`이 와서 기존 `expectApiError`로 검증할 수 있습니다.
- Controller는 이벤트를 쓰기 직전에 `assistantStreamEventSchema.parse()`를 실행합니다("반환 직전 parse" 규칙을 이벤트 단위로 적용).
- 응답 헤더: `Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`. `no-transform`이 있으면 Next 서버의 gzip 압축이 SSE를 버퍼링하지 않습니다. 실제로 그렇게 동작하는지는 Phase 8 완료 기준에서 `curl -N`으로 확인합니다.

### 5.3 Nest 구현 메모

- `@Sse()`는 GET만 지원하므로 `@Post()` + `@Res()`로 Express 응답에 직접 씁니다. 전역 Guard는 그대로 적용됩니다. 직접 응답을 쓰는 핸들러는 이것 하나이고, 이유를 주석으로 남깁니다.
- 클라이언트가 연결을 끊으면(`req.on('close')`) `AbortController`로 Provider 스트림을 중단합니다.

---

## 6. 백엔드 모듈

```text
apps/api/src/modules/assistant/
  assistant.module.ts          imports: SurveysModule, LlmModule
  admin-assistant.controller.ts  @Roles('admin')  messages(SSE), apply
  assistant.service.ts         흐름 조정: 대상 결정 → 스냅샷 → stream → 검증 → 재시도
  target-resolver.ts           4.1 (순수 함수)
  edit-plan.ts                 3.3 applyEditPlan, 참조 해석, 충돌 검사, diff (순수 함수)
  plan-policy.ts               P1, P6 정책 검사 (순수 함수)
  assistant-prompt.ts          시스템 프롬프트, 스냅샷 렌더링, 예시 (ASSISTANT_PROMPT.md)
  tagged-stream-parser.ts      <plan>/<reply> 점진 파서 (순수, 청크 경계 처리)
  policy-messages.ts           서버 고정 문구 (P1, P4, P8, P9, P11)
```

### 6.1 LLM 포트 확장 (`modules/llm`)

- `LlmProvider`에 `stream(request, signal): AsyncIterable<string>`를 추가합니다. Claude는 `messages.stream()`, ChatGPT는 Responses API `stream: true`의 텍스트 delta를 그대로 넘깁니다.
- `LlmService.stream(request, signal)`: 후보를 정하는 규칙은 `generate()`와 같습니다. **fallback은 첫 delta가 오기 전까지만** 합니다. 이미 텍스트를 보낸 뒤 실패하면 다음 Provider로 넘어가지 않고 `error` 이벤트를 보냅니다(사용자가 본 문장이 섞이지 않도록).
- 첫 토큰 제한 시간은 `LLM_TIMEOUT_MS`, 전체 제한 시간은 `ASSISTANT_STREAM_TIMEOUT_MS`입니다.
- `FakeLlmProvider`에 스크립트 스트림(청크 배열, 지연, 중간 실패)을 추가해 네트워크 없이 테스트합니다.
- 모델은 요약과 같은 `ANTHROPIC_MODEL`, `OPENAI_MODEL`을 씁니다. 새 환경변수를 만들지 않습니다(`.env.example`과 compose를 바꾸지 않음).

### 6.2 SurveysService 확장

- 다른 모듈의 Repository를 import하지 않는다는 규칙에 따라, 어시스턴트는 `SurveysService`만 씁니다.
- 새 메서드 `applyWithVersion(id, baseUpdatedAt, build)`: 4.2의 트랜잭션을 하나로 실행합니다. `build(현재 설문) → { meta, questions }`는 어시스턴트가 넘기는 콜백이라, surveys 모듈은 편집 계획을 몰라도 되고 어시스턴트는 Repository를 import하지 않습니다. 구조 교체는 `replaceStructure`와 같은 private `writeStructure`를 씁니다.

---

## 7. 프론트엔드: 채팅 화면

### 7.1 화면 구성 (`/admin/assistant`, Astryx 템플릿 `ai-chat`)

```text
┌ AppShell ─────────────────────────────────────────────────────────┐
│ SideNav  │ 설문 편집 어시스턴트       대상: [#4 사내 교육 만족도 ▾] ● 편집 가능 │
│ ...      │───────────────────────────────────────────────────────│
│ 편집      │ ChatSystemMessage  "대상 설문: #4 사내 교육 만족도"         │
│ 어시스턴트 │                          ┌──────────────────────────┐ │
│          │                          │ 3번째 문항의 3번 보기 지워줘 │ │ user
│          │                          └──────────────────────────┘ │
│          │ ChatToolCalls  ✓ 설문 #4 조회  ✓ 변경안 검증               │
│          │ 3번 문항 "가장 도움이 된 과정"에서 3번 보기를 삭제합니다.      │ assistant (스트림)
│          │ ┌ 변경안 카드 (Card) ─────────────────────────────────┐  │
│          │ │ [삭제] Q3 · 보기 3  "외부 강사 특강"                  │  │
│          │ │ 기준: 2026-12-05 14:02 수정본                       │  │
│          │ │                    [편집 화면에서 보기] [취소] [적용] │  │
│          │ └────────────────────────────────────────────────────┘  │
│          │ ┌ ChatComposer ────────────────────────── [■ 중지] ┐   │
│          │ │ 무엇을 바꿀까요? 예: 2번 문항을 척도로 바꿔줘          │   │
└──────────┴───────────────────────────────────────────────────────┘
```

| 부분 | Astryx | 비고 |
| --- | --- | --- |
| 화면 뼈대 | `ChatLayout` + `ChatMessageList`(`isStreaming`) | 템플릿 `ai-chat`에서 시작. 템플릿이 쓰는 `@heroicons/react`는 추가하지 않고 `components/icons.tsx`로 바꿈 |
| 첫 화면 | `ai-chat-landing` 패턴: 예시 명령 버튼 3개 | 누르면 입력창에 채움(바로 보내지 않음) |
| 메시지 | `ChatMessage` + `ChatMessageBubble` + `Text` | **일반 텍스트만** 렌더링. `Markdown`, `dangerouslySetInnerHTML` 금지(요약과 같은 규칙) |
| 로딩 | `ChatMessage`(assistant) + `Spinner` + `Text` "변경안을 만드는 중…" | 전송 직후부터 첫 `text-delta`까지. plan을 먼저 검증하느라 1~3초 걸리는 것은 로딩 표시로 충분(사용자 결정) |
| 진행 단계 | `ChatToolCalls` | `status` 이벤트: 설문 조회, 변경안 검증, 다시 시도 |
| 대상 표시·변경 | `Token` + `Select`(설문 목록) + `StatusDot`(잠김·편집 가능) | 대상이 바뀌면 `ChatSystemMessage` |
| 변경안 카드 | `Card` + `Table`(종류 `Token` / 위치 / 전 → 후) + `Banner`(경고) + `Button` | `result.plan.changes`만으로 그림 |
| 입력 | `ChatComposer` (`isStopShown`, `onStop`) | 스트리밍 중에는 중지 버튼, 전송 비활성 |
| 비활성 | `Overlay`(`scrim="light"`, `align="center"`) + `EmptyState` | 7.3 |

- 관리자 메뉴(`app-nav`)에 "편집 어시스턴트"를 추가합니다. 편집 화면에는 "어시스턴트로 수정" 링크(`/admin/assistant?surveyId=4`)를 둡니다.

> **구현(8-③)과 다른 점**
> - 대상 선택은 `Select`가 아니라 Astryx `Selector`(검색 가능)입니다. 대상 칩은 `Token`(#id) + `StatusDot`(잠김·편집 가능) + 응답 수 안내입니다.
> - 진행 단계 라벨은 `status` 이벤트 그대로 "변경안 만들기 / 변경안 검증 / 다시 시도"입니다(서버가 "설문 조회" 단계를 따로 보내지 않음).
> - 카드 표는 종류 / 위치 / 변경 전 / 변경 후 네 열이고, 위치 번호는 변경 전 기준이라고 카드에 적습니다.
> - 적용·취소·새 메시지 뒤의 카드는 남겨 두고 상태 문구(적용했습니다 / 취소 / 더 이상 적용할 수 없음)를 붙입니다. [편집 화면에서 보기]는 언제나 보입니다.

### 7.2 상태와 스트림 처리

```text
apps/web/src/
  lib/api/event-stream.ts             postEventStream(path, body, schema, signal): AsyncGenerator
  lib/api/sse-parser.ts               청크 → 이벤트 문자열 (순수 함수, 경계·ping 처리)
  features/assistant/
    assistant-state.ts                reducer: messages, target, pendingPlan, streaming, restore (순수 함수)
    assistant-storage.ts              sessionStorage 저장·복원 (Zod parse)
    assistant-chat.tsx                ChatLayout, 스트림 구독, 중지
    plan-card.tsx                     변경안 카드, 적용
    target-picker.tsx
  app/(app)/admin/assistant/page.tsx
```

- `postEventStream`: `fetch(POST)` → `res.ok`가 아니면 JSON 에러를 `apiErrorSchema`로 parse해 기존 방식대로 던짐 → `res.body.pipeThrough(new TextDecoderStream())` → `sse-parser` → `JSON.parse` → `assistantStreamEventSchema.parse` → yield. POST라서 `EventSource`는 쓸 수 없습니다.
- reducer는 이벤트를 그대로 받습니다(`{ type: 'stream', event }`). `text-delta`는 마지막 assistant 메시지에 이어 붙이고, `result`는 `pendingPlan`을 정하고, `context`는 대상을 바꿉니다.
- **pendingPlan은 하나뿐입니다.** 새 메시지를 보내거나 적용하거나 취소하면 사라집니다. 오래된 카드의 [적용]은 비활성화합니다.
- 적용에 성공하면 시스템 메시지 "설문 #4에 적용했습니다 (변경 1건)"과 편집 화면 링크를 표시합니다. `409 SURVEY_CHANGED`/`SURVEY_LOCKED`는 `ERROR_MESSAGES`의 문구를 카드에 표시합니다.
- 중지: `AbortController.abort()` → 서버가 연결 종료를 감지해 Provider 스트림을 중단합니다. 받은 텍스트까지만 남기고 "중지됨"을 표시하며, 그 턴의 계획은 버립니다.
- 대화는 서버에 저장하지 않고(1.4 OUT) **탭의 `sessionStorage`에만** 보관합니다. 다른 화면에 다녀오거나 새로고침해도 남고, 탭을 닫거나 로그아웃하면 사라집니다(`assistant-storage.ts`).
  - 키는 `evalur:assistant-chat:<userId>`라서 같은 탭에서 다른 관리자로 로그인해도 보이지 않습니다. 로그아웃하면 이 접두어의 키를 모두 지웁니다.
  - 상태가 바뀔 때마다 최근 `STORED_ENTRIES_MAX`(200)개 항목을 저장합니다. 저장값은 읽을 때 Zod로 parse하고, 형식이 맞지 않거나 저장소를 쓸 수 없으면 빈 대화로 시작합니다.
  - 서버 렌더링 결과와 맞추려고 첫 렌더링은 빈 대화이고, 마운트 직후 `restore` 액션으로 복원합니다.
  - 복원할 때 끊긴 턴(`loading`·`streaming`)은 `stopped`로 바꾸고 그 턴의 변경안은 버립니다. 진행 중이던 단계는 `error`로 끝냅니다. `applying`이던 카드는 `pending`으로 되돌립니다. 다시 적용해도 서버가 `baseUpdatedAt`으로 이중 적용을 막습니다(이미 적용됐다면 409 `SURVEY_CHANGED`).
  - 대상 설문은 페이지가 받은 최신 목록에 있으면 그 값으로 바꿉니다. URL `?surveyId`가 복원한 대상과 다르면 URL 쪽으로 바꾸고 시스템 메시지를 남깁니다.
- **종료 구분선(사용자 결정):** 변경안을 적용하거나(`plan-applied`, 적용 시스템 메시지 뒤) 취소하거나(`plan-cancel`) 답변을 중지하면(`stop`, 복원 때 끊긴 턴 포함) 대화 끝에 `divider` 항목을 넣고 `Divider`(label: 적용 완료/변경안 취소/중지됨)로 그립니다.
  - 마지막 구분선보다 앞의 항목은 **닫힌 구간**입니다. 변경안 카드는 상태와 상관없이 [적용]·[취소]를 숨기고, reducer도 닫힌 구간 항목의 `plan-apply`·`plan-cancel`을 무시합니다.
  - 적용 중(`applying`)에는 입력창을 막습니다. 적용 결과(시스템 메시지·구분선)가 항상 대화 끝에 붙게 하려는 것입니다.
  - **요청 `history`는 마지막 구분선 뒤부터 새로 시작합니다(사용자 결정).** 끝난 구간의 대화가 새 요청의 해석(정정·지시어)에 섞이지 않게 하려는 것입니다. 대상 설문은 history가 아니라 `surveyId`로 이어지므로 구분선 뒤에도 유지됩니다.
- **[새 대화] 버튼(사용자 결정):** 대화를 비우고 `sessionStorage` 값을 지웁니다. 대상 설문은 유지합니다. 대화가 없거나 응답·적용이 진행 중이면 비활성화합니다.

### 7.3 키가 없을 때: 채팅 자체를 막음 (사용자 결정)

멘트로 안내하지 않고, **프롬프트 입력 자체를 막습니다.**

- 화면을 열 때 `GET /admin/settings/llm`의 `activeOrder`가 비어 있으면 채팅 영역 전체(`ChatLayout`)를 `Overlay`로 덮습니다. 아래 채팅 영역은 반투명 덮개(`scrim="light"`)로 가리고 `inert`로 포커스와 입력을 막습니다. 블러는 쓰지 않습니다(사용자 결정).
- 가운데에는 `EmptyState`를 둡니다. 제목 "LLM API 키 등록이 필요합니다", 설명 "`.env`에 `ANTHROPIC_API_KEY` 또는 `OPENAI_API_KEY`를 넣고 서비스를 다시 시작하면 어시스턴트를 쓸 수 있습니다.", 버튼 "LLM 설정 보기"(`/admin/settings`).
- 이 상태에서는 메시지를 보낼 방법이 없으므로 `POST /messages`를 호출하지 않습니다. 서버의 `503 LLM_DISABLED`는 화면을 우회한 호출을 막는 안전망으로 그대로 둡니다.
- **구현(8-③)**: StyleX 컴파일러 플러그인이 없어 `xstyle`로 블러를 줄 수 없어 **`scrim="light"`만** 씁니다. `ChatLayout`의 입력창은 화면 하단에 고정되어 Overlay 밖으로 빠져나가므로, 키가 없을 때는 `ChatLayout`을 쓰지 않고 정적인 미리보기(`ChatMessageList` + 비활성 `ChatComposer`)를 `inert`로 감싸 Overlay 아래에 둡니다. 이 컴포넌트는 서버에서 `activeOrder`를 확인한 뒤에만 렌더링되므로 스트림 코드가 아예 실리지 않습니다.

### 7.4 shadcn·AI SDK를 참고한 점과 쓰지 않는 이유

| shadcn / AI SDK | 이 프로젝트 | 판단 |
| --- | --- | --- |
| AI Elements `Message`, `Prompt Input`, `Tool`, `Plan`, `Confirmation`, `Suggestion` | `ChatMessage`, `ChatComposer`, `ChatToolCalls`, 변경안 `Card`, 예시 명령 버튼 | **화면 구성(메시지 + 도구 진행 + 계획 확인 + 승인)만 참고.** CLAUDE.md 규칙상 shadcn·Tailwind를 추가하지 않고, Astryx에 같은 역할의 Chat 컴포넌트가 있음 |
| `useChat` + UI Message Stream 프로토콜 (`ai`, `@ai-sdk/react`) | `postEventStream` + reducer + shared 이벤트 스키마 | 쓰지 않음. LLM 호출은 Nest의 `LlmService`로만 하고, 필요한 이벤트가 6종뿐이라 프로토콜 전체를 맞출 이유가 없음. 이벤트 형식이 shared Zod 스키마 하나로 web·api에서 검증됨 |
| AI SDK의 tool approval (`needsApproval`) | 변경안 카드의 [적용] → `/apply` | 같은 human-in-the-loop 개념. 승인 결과를 모델에 다시 보내지 않고 서버 API로 바로 저장 |
| `@shadcn/helpers/ai-sdk`의 스크립트 대화(키 없이 UI 시연·테스트) | `FakeLlmProvider` 스크립트 스트림 + reducer 단위 테스트 | 같은 목적(결정적인 스트림으로 UI·흐름 검증)을 기존 테스트 구조로 해결 |

---

## 8. 테스트

| 파일 | 종류 | 검증 내용 |
| --- | --- | --- |
| `shared/src/schemas/assistant.test.ts` | 단위 | op·intent discriminatedUnion, 동작 개수 상한, 문자열 길이, 이벤트 스키마 |
| `api/.../edit-plan.spec.ts` | 단위 | 스냅샷 번호(삭제 뒤 밀림), 범위 초과, 충돌 4종, 보기 2개 미만, 유형 변경 표(3.4), move 최종 위치, diff, 문항 추가(맨 뒤·위치·여러 개 순서·이동과 함께·참조 오류·50개 상한) |
| `api/.../plan-policy.spec.ts` | 단위 | P1 잠금(meta만 통과, 문항 추가도 거절), P6 근거 검사(공백·따옴표 정규화, 추가 문항의 제목·보기) |
| `api/.../target-resolver.spec.ts` | 단위 | id 패턴, "3번 문항"은 설문 id로 오인하지 않음, id 2개 → P9, body fallback, 없음 → P8 |
| `api/.../tagged-stream-parser.spec.ts` | 단위 | 태그가 청크 경계에서 잘림, plan 앞 공백, reply 누락, 닫는 태그 누락 |
| `api/.../assistant-prompt.spec.ts` | 단위 | 스냅샷 이스케이프, 글자 수 예산 초과 시 축약, 예시가 `editPlanSchema`를 통과, edit 예시가 P1·P6·`applyEditPlan`을 통과 |
| `api/.../llm.service.spec.ts` (추가) | 단위 | stream: 첫 delta 전 실패 → 다음 Provider, 첫 delta 후 실패 → fallback 없음 |
| `api/test/assistant.e2e-spec.ts` | e2e | 비로그인 401, respondent 403(두 API 모두), 키 없음 → JSON 503, Fake 스트림의 이벤트 순서, 잘못된 JSON → 재시도 성공, 잠긴 설문 → 서버 고정 문구, apply 성공·`SURVEY_CHANGED`·`SURVEY_LOCKED`·`EDIT_PLAN_INVALID` |
| `web/.../sse-parser.test.ts`, `assistant-state.test.ts` | 단위 | 청크 경계, ping 무시, 이벤트 → 상태 전이, 오래된 계획 무효화 |
| `e2e/assistant.spec.ts` | Playwright | CI(키 없음)에서 "LLM API 키 등록이 필요합니다" 오버레이가 보이고 입력창에 포커스할 수 없음. 스트림 동작은 api e2e와 web 단위 테스트로 검증 |
| `api/test/assistant-golden/` | 수동 평가 | 실제 키로 골든 셋 실행([ASSISTANT_PROMPT.md 7장](ASSISTANT_PROMPT.md#7-평가-골든-셋)). CI에서는 실행하지 않음 |

---

## 9. 위험과 대응

| 위험 | 대응 |
| --- | --- |
| Next rewrite가 SSE를 버퍼링해 한꺼번에 도착 | `Cache-Control: no-transform`, Phase 8 첫 완료 기준으로 `curl -N http://localhost:3000/api/...`에서 이벤트가 나눠서 오는지 확인. 안 되면 대안: Next Route Handler에서 api로 프록시(`fetch` → `ReadableStream` 그대로 반환) |
| 모델이 말로는 맞게 설명하고 계획은 다르게 냄 | 출력 순서를 plan → reply로 고정, 화면에는 서버 diff만 근거로 표시 |
| 모델 품질 편차(Haiku급 모델) | 예시 중심 프롬프트, 결정적 검증, 1회 재시도, 골든 셋으로 회귀 확인 |
| 범위 확대 | 핵심 기능이 끝난 뒤의 확장 항목으로 둠. 키가 없으면 메뉴만 비활성 |
