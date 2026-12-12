import { type APIRequestContext, expect, type Page, request } from '@playwright/test';
import { adminSurveyDetailSchema, type SurveyCreateInput } from '@survey/shared';

/** docker compose 시드 계정 (.env 의 SEED_* 를 바꿨다면 같은 이름의 환경변수로 덮어쓴다) */
export const ACCOUNTS = {
  admin: {
    email: process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com',
    password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin1234!',
  },
  respondent: {
    email: process.env.SEED_RESPONDENT_EMAIL ?? 'respondent@example.com',
    password: process.env.SEED_RESPONDENT_PASSWORD ?? 'Respondent1234!',
  },
} as const;

export type Role = keyof typeof ACCOUNTS;

const baseURL = () => process.env.E2E_BASE_URL ?? 'http://localhost:3000';

/** 화면으로 로그인한다 (login-card 폼) */
export async function loginViaUi(page: Page, role: Role) {
  await page.goto('/login');
  await page.getByLabel('이메일').fill(ACCOUNTS[role].email);
  await page.getByLabel('비밀번호').fill(ACCOUNTS[role].password);
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page).toHaveURL(role === 'admin' ? /\/admin\/surveys$/ : /\/surveys$/);
}

/** API 로 로그인한 요청 컨텍스트 (세션 쿠키를 컨텍스트가 보관) */
export async function apiAs(role: Role): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL: baseURL() });
  const res = await ctx.post('/api/auth/login', { data: ACCOUNTS[role] });
  expect(res.status()).toBe(200);
  return ctx;
}

/** 테스트 전용 설문을 만들고 발행한다. 실행할 때마다 새 설문이라 반복 실행해도 결과가 같다. */
export async function createPublishedSurvey(admin: APIRequestContext, input: SurveyCreateInput) {
  const created = await admin.post('/api/admin/surveys', { data: input });
  expect(created.status()).toBe(201);
  const survey = adminSurveyDetailSchema.parse(await created.json());
  const published = await admin.patch(`/api/admin/surveys/${survey.id}`, { data: { status: 'published' } });
  expect(published.status()).toBe(200);
  return survey;
}

export const uniqueTitle = (prefix: string) => `${prefix} ${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`;
