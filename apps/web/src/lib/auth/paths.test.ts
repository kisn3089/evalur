import { describe, expect, it } from 'vitest';
import { homePathFor, safeNextPath } from './paths';

describe('safeNextPath (오픈 리다이렉트 방지)', () => {
  it.each(['/surveys', '/admin/surveys/3/results?tab=1'])('같은 사이트 경로 %s 는 허용', (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', '', '/login', '/api/auth/me'])(
    '%s 는 거부',
    (p) => {
      expect(safeNextPath(p)).toBeNull();
    },
  );

  it('null/undefined 는 null', () => {
    expect(safeNextPath(null)).toBeNull();
    expect(safeNextPath(undefined)).toBeNull();
  });
});

describe('homePathFor', () => {
  it('역할별 기본 화면', () => {
    expect(homePathFor('admin')).toBe('/admin/surveys');
    expect(homePathFor('respondent')).toBe('/surveys');
  });
});
