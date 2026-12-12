import { z } from 'zod';
import { JWT_SECRET_MIN_LENGTH, JWT_TTL_HOURS_DEFAULT } from './constants.js';

/**
 * 시작 시점에 한 번 검증한다. 값이 잘못되면 컨테이너가 즉시 종료되어 원인이 로그 첫 줄에 남는다.
 * 빈 문자열은 "설정하지 않음"으로 본다 (compose 의 `${VAR:-}` 는 빈 문자열을 넘긴다).
 */
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL 이 필요합니다.'),
  API_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(4000)),
  JWT_SECRET: z.preprocess(
    emptyToUndefined,
    z
      .string({ error: 'JWT_SECRET 이 필요합니다.' })
      .min(JWT_SECRET_MIN_LENGTH, `JWT_SECRET 은 ${JWT_SECRET_MIN_LENGTH}자 이상이어야 합니다.`),
  ),
  JWT_TTL_HOURS: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .positive()
      .max(24 * 30)
      .default(JWT_TTL_HOURS_DEFAULT),
  ),
  COOKIE_SECURE: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
  // LLM: 키가 있는 Provider 만 요약 후보가 된다. 둘 다 없으면 요약 기능만 비활성(F-SUM-2).
  ANTHROPIC_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  ANTHROPIC_MODEL: z.preprocess(emptyToUndefined, z.string().default('claude-haiku-5-5')),
  OPENAI_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  OPENAI_MODEL: z.preprocess(emptyToUndefined, z.string().default('gpt-6-luna')),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`환경변수 검증 실패\n${lines.join('\n')}`);
  }
  return result.data;
}
