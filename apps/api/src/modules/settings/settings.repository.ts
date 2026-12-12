import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Database } from '../../db/client.js';
import { DRIZZLE } from '../../db/db.module.js';
import { appSettings } from '../../db/schema.js';

@Injectable()
export class SettingsRepository {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async get(key: string): Promise<{ value: unknown; updatedAt: Date } | null> {
    const [row] = await this.db
      .select({ value: appSettings.value, updatedAt: appSettings.updatedAt })
      .from(appSettings)
      .where(eq(appSettings.key, key));
    return row ?? null;
  }

  async set(key: string, value: unknown, updatedBy: number): Promise<Date> {
    const now = new Date();
    await this.db
      .insert(appSettings)
      .values({ key, value, updatedBy, updatedAt: now })
      .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy, updatedAt: now } });
    return now;
  }
}
