/**
 * 컨테이너 시작 시 1회 실행 (docker compose 의 migrate 서비스).
 * drizzle/ 폴더의 SQL(테이블 + 저장 프로시저)을 순서대로 적용하고 이력을 남긴다.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb, createPool } from '../db/client.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// src/scripts → ../../drizzle,  dist/scripts → ../../drizzle  (둘 다 apps/api/drizzle)
const migrationsFolder = process.env.MIGRATIONS_DIR ?? path.resolve(here, '../../drizzle');

const pool = createPool();
try {
  await migrate(createDb(pool), { migrationsFolder });
  console.log(`[migrate] applied migrations from ${migrationsFolder}`);
} catch (error) {
  console.error('[migrate] failed', error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
