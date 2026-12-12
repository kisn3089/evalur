import { SURVEY_STATUSES, type SurveyStatus } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { AppException } from '../../common/errors/app.exception.js';
import {
  assertSurveyStatusTransition,
  checkSurveyStatusTransition,
  type TransitionRejection,
} from './survey-status-transition.js';

/** SPEC 3.2 표를 그대로 옮긴 기대값 (문항 ≥1, 응답 0 기준) */
const EXPECTED: Record<SurveyStatus, Record<SurveyStatus, TransitionRejection | null>> = {
  draft: { draft: null, published: null, closed: 'NOT_ALLOWED' },
  published: { draft: null, published: null, closed: null },
  closed: { draft: 'NOT_ALLOWED', published: null, closed: null },
};

const pairs = SURVEY_STATUSES.flatMap((from) => SURVEY_STATUSES.map((to) => ({ from, to })));

describe('checkSurveyStatusTransition (SPEC 3.2)', () => {
  it.each(pairs)('$from → $to (문항 1, 응답 0)', ({ from, to }) => {
    expect(checkSurveyStatusTransition({ from, to, questionCount: 1, responseCount: 0 })).toBe(EXPECTED[from][to]);
  });

  it('문항이 없으면 발행할 수 없다', () => {
    expect(checkSurveyStatusTransition({ from: 'draft', to: 'published', questionCount: 0, responseCount: 0 })).toBe(
      'NO_QUESTIONS',
    );
  });

  it('응답이 있으면 published → draft 불가, closed 는 가능', () => {
    const base = { from: 'published' as const, questionCount: 3, responseCount: 2 };
    expect(checkSurveyStatusTransition({ ...base, to: 'draft' })).toBe('HAS_RESPONSES');
    expect(checkSurveyStatusTransition({ ...base, to: 'closed' })).toBeNull();
  });

  it('응답이 있어도 closed → published(다시 열기)는 가능', () => {
    expect(checkSurveyStatusTransition({ from: 'closed', to: 'published', questionCount: 3, responseCount: 5 })).toBeNull();
  });

  it.each(SURVEY_STATUSES)('같은 상태(%s)로의 요청은 조건과 무관하게 허용(변화 없음)', (s) => {
    expect(checkSurveyStatusTransition({ from: s, to: s, questionCount: 0, responseCount: 9 })).toBeNull();
  });
});

describe('assertSurveyStatusTransition', () => {
  it('거부되면 409 INVALID_STATUS_TRANSITION 과 details.status', () => {
    let caught: unknown;
    try {
      assertSurveyStatusTransition({ from: 'draft', to: 'closed', questionCount: 1, responseCount: 0 });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AppException);
    if (!(caught instanceof AppException)) return;
    expect(caught.getStatus()).toBe(409);
    expect(caught.code).toBe('INVALID_STATUS_TRANSITION');
    expect(caught.details?.status?.[0]).toContain('draft → closed');
  });
});
