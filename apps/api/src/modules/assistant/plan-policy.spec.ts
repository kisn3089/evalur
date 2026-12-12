import type { EditOperation } from '@survey/shared';
import { describe, expect, it } from 'vitest';
import { checkPolicy, findUngroundedTexts, normalizeText } from './plan-policy.js';

describe('checkPolicy (ASSISTANT_DESIGN 4장)', () => {
  it('P1: 잠긴 설문은 meta.update 만 통과한다', () => {
    const request = '제목을 "하반기 조사"로 바꿔줘';
    expect(checkPolicy({ operations: [{ op: 'meta.update', title: '하반기 조사' }], isLocked: true, request })).toBeNull();
    expect(checkPolicy({ operations: [{ op: 'question.delete', question: 1 }], isLocked: true, request: '1번 삭제' })).toBe('locked');
    expect(
      checkPolicy({
        operations: [{ op: 'meta.update', title: '하반기 조사' }, { op: 'question.delete', question: 1 }],
        isLocked: true,
        request,
      }),
    ).toBe('locked');
    expect(checkPolicy({ operations: [{ op: 'question.delete', question: 1 }], isLocked: false, request: '1번 삭제' })).toBeNull();
    expect(
      checkPolicy({ operations: [{ op: 'question.add', type: 'scale', title: '추천 의향' }], isLocked: true, request: "'추천 의향' 척도 문항 추가" }),
    ).toBe('locked');
  });

  it('P6: 추가하는 문항의 제목·보기도 요청 안에 있어야 한다', () => {
    const request = "'근무지' 단일 선택 문항 추가하고 보기는 '본사', '지사'";
    const add = (options: string[]): EditOperation[] => [{ op: 'question.add', type: 'single_choice', title: '근무지', options }];
    expect(checkPolicy({ operations: add(['본사', '지사']), isLocked: false, request })).toBeNull();
    expect(checkPolicy({ operations: add(['본사', '지사', '재택']), isLocked: false, request })).toBe('generate_text');
    expect(
      checkPolicy({ operations: [{ op: 'question.add', type: 'scale', title: '교육 만족도는 어떠셨나요?' }], isLocked: false, request: '만족도 문항 하나 추가해줘' }),
    ).toBe('generate_text');
  });

  it('P6: 요청에 없는 문구를 넣으면 generate_text', () => {
    expect(
      checkPolicy({
        operations: [{ op: 'question.update', question: 1, title: '온보딩 기간이 알맞았나요?' }],
        isLocked: false,
        request: '1번 문항 제목 좀 더 자연스럽게 바꿔줘',
      }),
    ).toBe('generate_text');
  });
});

describe('findUngroundedTexts (P6)', () => {
  it('따옴표·공백 차이는 무시하고 요청 안의 문구면 통과', () => {
    expect(findUngroundedTexts([{ op: 'option.update', question: 2, option: 4, label: '“사옥  투어”' }], '2번 문항 4번 보기를 "사옥 투어"로 바꿔줘')).toEqual([]);
    expect(
      findUngroundedTexts([{ op: 'question.changeType', question: 4, to: 'single_choice', options: ['없음', '있음'] }], "보기는 '없음', '있음'으로 해줘"),
    ).toEqual([]);
  });

  it('맞춤법을 고쳐 적거나 지어낸 문구는 걸린다', () => {
    expect(findUngroundedTexts([{ op: 'option.add', question: 1, label: '모르겠어요' }], "보기에 '모르겠어' 추가")).toEqual(['모르겠어요']);
  });

  it('빈 설명(설명 지우기)은 지어낸 문구가 아니다', () => {
    expect(findUngroundedTexts([{ op: 'meta.update', description: '' }], '설명 지워줘')).toEqual([]);
  });

  it('normalizeText: NFC, 공백, 감싼 따옴표', () => {
    expect(normalizeText('  「사내   투어」 ')).toBe('사내 투어');
    expect(normalizeText('가')).toBe('가');
  });
});
