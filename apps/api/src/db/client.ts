import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type Database = NodePgDatabase<typeof schema>;

export function createPool(connectionString = process.env.DATABASE_URL): pg.Pool {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }
  return new pg.Pool({ connectionString, max: 10 });
}

export function createDb(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}

/** db.transaction(cb) 의 cb 가 받는 트랜잭션 객체 */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Repository 메서드가 트랜잭션 안·밖에서 모두 쓰이도록 받는 실행기 */
export type DbExecutor = Database | Tx;
