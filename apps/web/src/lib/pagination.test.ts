import { describe, expect, it } from 'vitest';
import { outOfRangeRedirect, pageHref, parsePageParam, totalPagesOf } from './pagination';

describe('parsePageParam', () => {
  it.each([
    ['3', 3],
    ['1', 1],
  ])('%s → %i', (raw, expected) => {
    expect(parsePageParam(raw)).toBe(expected);
  });

  it.each([undefined, '', '0', '-1', '1.5', 'abc', '2abc', '99999999999999999999', ['2', '3']])(
    '잘못된 값 %j 는 1페이지',
    (raw) => {
      expect(parsePageParam(raw)).toBe(1);
    },
  );
});

describe('totalPagesOf', () => {
  it.each([
    [0, 20, 1],
    [1, 20, 1],
    [20, 20, 1],
    [21, 20, 2],
    [100, 20, 5],
  ])('total %i, pageSize %i → %i페이지', (total, pageSize, expected) => {
    expect(totalPagesOf(total, pageSize)).toBe(expected);
  });
});

describe('pageHref', () => {
  it('1페이지는 query 없이, 나머지는 ?page=', () => {
    expect(pageHref('/admin/surveys', 1)).toBe('/admin/surveys');
    expect(pageHref('/admin/surveys', 3)).toBe('/admin/surveys?page=3');
  });
});

describe('outOfRangeRedirect', () => {
  it('마지막 페이지 안이면 null', () => {
    expect(outOfRangeRedirect('/surveys', { page: 2, pageSize: 20, total: 21 })).toBeNull();
    expect(outOfRangeRedirect('/surveys', { page: 1, pageSize: 20, total: 0 })).toBeNull();
  });

  it('넘으면 마지막 페이지로, 목록이 비면 1페이지로', () => {
    expect(outOfRangeRedirect('/surveys', { page: 9, pageSize: 20, total: 41 })).toBe('/surveys?page=3');
    expect(outOfRangeRedirect('/surveys', { page: 2, pageSize: 20, total: 0 })).toBe('/surveys');
  });
});
