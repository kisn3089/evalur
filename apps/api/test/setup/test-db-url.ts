/**
 * e2e·통합 테스트 전용 DB. 개발 DB(evalur)를 TRUNCATE 하지 않도록 별도 이름을 쓴다.
 * 로컬: pnpm db:up (호스트 5433) / CI: services.postgres
 */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://evalur:evalur_dev_password@localhost:5433/evalur_test';
