import { describe, expect, it } from 'vitest';
import '../index.js';
import { QUESTIONS_MAX } from '../constants.js';
import { surveyCreateSchema, surveyMetaUpdateSchema, surveyStructureSchema } from './survey.js';

const choice = (labels: string[]) => ({
  type: 'single_choice' as const,
  title: '문항',
  required: true,
  options: labels.map((label) => ({ label })),
});

const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((i) => i.path.map(String).join('.')) ?? [];

describe('surveyStructureSchema', () => {
  it('4가지 유형의 문항을 받는다', () => {
    const parsed = surveyStructureSchema.parse({
      questions: [
        choice(['a', 'b']),
        { type: 'multiple_choice', title: 'm', required: false, options: [{ label: 'x' }, { label: 'y' }] },
        { type: 'text', title: 't', required: false },
        { type: 'scale', title: 's', required: true },
      ],
    });
    expect(parsed.questions.map((q) => q.type)).toEqual(['single_choice', 'multiple_choice', 'text', 'scale']);
  });

  it('문항이 0개면 거부한다', () => {
    const result = surveyStructureSchema.safeParse({ questions: [] });
    expect(result.error?.issues[0]?.message).toBe('문항을 1개 이상 추가해 주세요.');
  });

  it(`문항은 ${QUESTIONS_MAX}개까지`, () => {
    const questions = Array.from({ length: QUESTIONS_MAX + 1 }, () => ({ type: 'text', title: 't', required: false }));
    expect(surveyStructureSchema.safeParse({ questions }).success).toBe(false);
  });

  it('선택형 보기가 2개 미만이면 거부한다', () => {
    const result = surveyStructureSchema.safeParse({ questions: [choice(['only'])] });
    expect(issuePaths(result)).toEqual(['questions.0.options']);
  });

  it('같은 문항 안의 중복 보기는 두 번째 보기 경로로 거부한다', () => {
    const result = surveyStructureSchema.safeParse({ questions: [choice(['a', 'b', ' a '])] });
    expect(issuePaths(result)).toEqual(['questions.0.options.2.label']);
  });

  it('주관식·척도에 options 가 와도 결과에서 버린다', () => {
    const parsed = surveyStructureSchema.parse({
      questions: [{ type: 'text', title: 't', required: true, options: [{ label: 'x' }] }],
    });
    expect(parsed.questions[0]).not.toHaveProperty('options');
  });

  it('알 수 없는 type 은 거부한다', () => {
    expect(surveyStructureSchema.safeParse({ questions: [{ type: 'ranking', title: 't', required: true }] }).success).toBe(
      false,
    );
  });
});

describe('surveyCreateSchema', () => {
  it('제목 공백은 trim 후 빈 값으로 보고 거부, 설명은 기본값 빈 문자열', () => {
    const bad = surveyCreateSchema.safeParse({ title: '   ', questions: [choice(['a', 'b'])] });
    expect(bad.error?.issues[0]?.message).toBe('설문 제목을 입력해 주세요.');

    const ok = surveyCreateSchema.parse({ title: ' 제목 ', questions: [choice(['a', 'b'])] });
    expect(ok).toMatchObject({ title: '제목', description: '' });
  });
});

describe('surveyMetaUpdateSchema', () => {
  it('변경할 항목이 없으면 거부한다', () => {
    expect(surveyMetaUpdateSchema.safeParse({}).success).toBe(false);
  });

  it('상태만 바꿀 수 있다', () => {
    expect(surveyMetaUpdateSchema.parse({ status: 'closed' })).toEqual({ status: 'closed' });
  });
});
