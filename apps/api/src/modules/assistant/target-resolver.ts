/**
 * 대상 설문 결정 (docs/ASSISTANT_DESIGN.md 4.1). 순수 함수.
 * LLM 에게 고르게 하지 않는다 — 잘못 고르면 다른 설문을 고치게 되고, 이 판단은 정규식으로 충분하다.
 */
export type TargetResolution =
  | { kind: 'found'; surveyId: number; source: 'message' | 'current' }
  | { kind: 'missing' }
  | { kind: 'multiple'; surveyIds: number[] };

/** "id 4", "id: 4", "id가 4", "아이디 4", "4번 설문", "#4". "3번 문항"·"3번 보기"는 설문 id 가 아니다. */
const SURVEY_ID_PATTERNS = [
  /(?:\bid|아이디)\s*(?:가|는|이|[:=])?\s*(\d+)/gi,
  /(\d+)\s*번\s*설문/g,
  /#\s*(\d+)/g,
] as const;

export function findSurveyIds(message: string): number[] {
  const ids = new Set<number>();
  for (const pattern of SURVEY_ID_PATTERNS) {
    for (const match of message.matchAll(pattern)) {
      const id = Number(match[1]);
      if (Number.isSafeInteger(id) && id > 0) ids.add(id);
    }
  }
  return [...ids];
}

/** 메시지의 id 가 대화의 현재 대상보다 우선한다 */
export function resolveTarget(message: string, currentSurveyId: number | null): TargetResolution {
  const ids = findSurveyIds(message);
  const [only] = ids;
  if (ids.length > 1) return { kind: 'multiple', surveyIds: ids };
  if (only !== undefined) return { kind: 'found', surveyId: only, source: 'message' };
  if (currentSurveyId !== null) return { kind: 'found', surveyId: currentSurveyId, source: 'current' };
  return { kind: 'missing' };
}
