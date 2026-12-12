import { defineConfig, devices } from '@playwright/test';

/**
 * 브라우저 E2E — docker compose 로 띄운 서비스(README 와 같은 실행 방식)를 대상으로 한다.
 *   cp .env.example .env && docker compose up -d --build --wait
 *   pnpm test:ui
 * 테스트는 매번 새 설문을 만들어 쓰므로 여러 번 실행해도 결과가 같다(샘플 데이터는 읽기만 함).
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 30_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
