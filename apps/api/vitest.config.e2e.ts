import { defineConfig } from 'vitest/config';
import { TEST_DATABASE_URL } from './test/setup/test-db-url.js';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['./test/setup/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: TEST_DATABASE_URL,
      JWT_SECRET: 'e2e-test-jwt-secret-at-least-32-characters',
      JWT_TTL_HOURS: '12',
      COOKIE_SECURE: 'false',
      // e2e 는 LLM 키 없이 실행한다 (F-SUM-2). Provider 동작은 createTestApp({ llmProviders }) 의 가짜로 검증
      ANTHROPIC_API_KEY: '',
      OPENAI_API_KEY: '',
    },
    // 같은 DB 를 공유하므로 파일 단위 병렬 실행을 끈다
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
