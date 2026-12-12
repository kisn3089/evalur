import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from '../../src/db/schema.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { TEST_DATABASE_URL } from '../setup/test-db-url.js';

export const TEST_USERS = {
  admin: { email: 'admin@test.local', password: 'Admin1234!', name: '테스트 관리자', role: 'admin' },
  respondent: { email: 'respondent@test.local', password: 'Respondent1234!', name: '테스트 응답자', role: 'respondent' },
} as const;

export type TestRole = keyof typeof TEST_USERS;

export function createTestDb() {
  const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 2 });
  return { pool, db: drizzle(pool, { schema }) };
}

/** 모든 테이블을 비우고 테스트 계정 2개를 만든다. 각 테스트 파일의 beforeAll/beforeEach 에서 호출. */
export async function resetDb(db: ReturnType<typeof createTestDb>['db']) {
  await db.execute(
    sql`TRUNCATE app_settings, answers, responses, text_summaries, question_options, questions, surveys, users RESTART IDENTITY CASCADE`,
  );
  for (const user of Object.values(TEST_USERS)) {
    await db.insert(schema.users).values({
      email: user.email,
      name: user.name,
      role: user.role,
      passwordHash: await hashPassword(user.password),
    });
  }
}
