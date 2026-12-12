import { Inject, Injectable } from '@nestjs/common';
import type { SessionUser } from '@survey/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { users } from '../../db/schema.js';

const sessionUserColumns = { id: users.id, email: users.email, name: users.name, role: users.role };

@Injectable()
export class AuthRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async findUserByEmail(email: string) {
    const [row] = await this.db
      .select({ ...sessionUserColumns, passwordHash: users.passwordHash, tokenVersion: users.tokenVersion })
      .from(users)
      .where(eq(users.email, email));
    return row ?? null;
  }

  /** 토큰의 sub·ver 와 일치하는 사용자. 역할을 매 요청 DB 에서 읽으므로 역할 변경이 즉시 반영된다. */
  async findTokenUser(userId: number, tokenVersion: number): Promise<SessionUser | null> {
    const [row] = await this.db
      .select(sessionUserColumns)
      .from(users)
      .where(and(eq(users.id, userId), eq(users.tokenVersion, tokenVersion)));
    return row ?? null;
  }

  /** 로그아웃: 버전을 올려 이 사용자에게 발급된 토큰을 모두 무효화한다. */
  async bumpTokenVersion(userId: number) {
    await this.db
      .update(users)
      .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
      .where(eq(users.id, userId));
  }
}
