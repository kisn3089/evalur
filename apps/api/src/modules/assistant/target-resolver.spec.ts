import { describe, expect, it } from 'vitest';
import { findSurveyIds, resolveTarget } from './target-resolver.js';

describe('findSurveyIds', () => {
  it.each([
    ['id 4인 설문에 3번째 문항의 3번 지워줘', [4]],
    ['id가 2인 설문의 2번째 문항 유형을 척도로 변경해줘', [2]],
    ['ID:12 설문 제목 바꿔줘', [12]],
    ['아이디 7 설문', [7]],
    ['4번 설문 2번 문항 삭제', [4]],
    ['설문 #9 보여줘', [9]],
    ['id 4 설문, 다시 말해 4번 설문', [4]],
    ['2번 문항의 3번 보기 지워줘', []],
    ['3번째 문항을 필수로', []],
    ['valid 한 요청입니다', []],
  ])('%s → %j', (message, expected) => {
    expect(findSurveyIds(message)).toEqual(expected);
  });
});

describe('resolveTarget (ASSISTANT_DESIGN 4.1)', () => {
  it('메시지에 id 가 있으면 그것이 현재 대상보다 우선한다', () => {
    expect(resolveTarget('id 4 설문 1번 문항 삭제', 2)).toEqual({ kind: 'found', surveyId: 4, source: 'message' });
  });

  it('메시지에 id 가 없으면 대화의 현재 대상을 쓴다', () => {
    expect(resolveTarget('3번 문항 삭제해줘', 2)).toEqual({ kind: 'found', surveyId: 2, source: 'current' });
  });

  it('둘 다 없으면 missing (P8)', () => {
    expect(resolveTarget('3번 문항 삭제해줘', null)).toEqual({ kind: 'missing' });
  });

  it('서로 다른 id 가 둘 이상이면 multiple (P9)', () => {
    expect(resolveTarget('id 2 와 id 3 설문 둘 다 제목 바꿔줘', null)).toEqual({ kind: 'multiple', surveyIds: [2, 3] });
  });
});
