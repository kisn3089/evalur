/** 이 프로젝트에서 의미 있게 다루는 Postgres SQLSTATE */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
  INVALID_TEXT_REPRESENTATION: '22P02',
  /** sp_survey_stats 가 없는 설문에 RAISE 하는 코드 */
  NO_DATA_FOUND: 'P0002',
} as const;

export type PgErrorInfo = { code: string; constraint?: string };

const hasStringProp = <K extends string>(value: object, key: K): value is Record<K, string> =>
  key in value && typeof Reflect.get(value, key) === 'string';

/**
 * pg 의 DatabaseError 를 찾는다. Drizzle 은 쿼리 오류를 DrizzleQueryError 로 감싸고 원본을 cause 에 둔다.
 * cause 체인을 몇 단계 따라가며 SQLSTATE(5자리 code)를 가진 객체를 찾는다.
 */
export function getPgError(error: unknown): PgErrorInfo | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth++) {
    if (hasStringProp(current, 'code') && /^[0-9A-Z]{5}$/.test(current.code) && 'severity' in current) {
      return {
        code: current.code,
        constraint: hasStringProp(current, 'constraint') ? current.constraint : undefined,
      };
    }
    current = Reflect.get(current, 'cause');
  }
  return null;
}

export function isPgError(error: unknown, code: string, constraint?: string): boolean {
  const pg = getPgError(error);
  return pg !== null && pg.code === code && (constraint === undefined || pg.constraint === constraint);
}
