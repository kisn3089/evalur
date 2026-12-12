import { expect, test } from '@playwright/test';
import { apiAs, createPublishedSurvey, loginViaUi, uniqueTitle } from './helpers';

/** F-RSP-2 → F-STAT-2: 응답자가 화면으로 제출한 응답이 관리자 결과 화면(프로시저 집계)에 반영된다. */
test('응답 제출 → 결과 화면 반영', async ({ browser }) => {
  const title = uniqueTitle('[E2E] 응답 흐름');
  const admin = await apiAs('admin');
  const survey = await createPublishedSurvey(admin, {
    title,
    description: 'Playwright 가 만든 설문',
    questions: [
      { type: 'single_choice', title: '가장 좋았던 과정', required: true, options: [{ label: '과정 A' }, { label: '과정 B' }] },
      { type: 'multiple_choice', title: '관심 주제', required: false, options: [{ label: '주제 X' }, { label: '주제 Y' }] },
      { type: 'scale', title: '전반 만족도', required: true },
      { type: 'text', title: '하고 싶은 말', required: false },
    ],
  });

  // ── 응답자 ──
  const respondentContext = await browser.newContext();
  const page = await respondentContext.newPage();
  await loginViaUi(page, 'respondent');
  const row = page.getByRole('row').filter({ hasText: title });
  await row.getByRole('link', { name: '응답하기' }).click();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  // 필수 문항을 비우고 제출하면 화면에서 먼저 막는다
  await page.getByRole('button', { name: '제출하기' }).click();
  await expect(page.getByText('필수 문항 2개에 답해 주세요.')).toBeVisible();

  await page.getByRole('radio', { name: '과정 B' }).check();
  await page.getByRole('checkbox', { name: '주제 Y' }).check();
  await page.getByRole('radio', { name: '4점' }).click();
  await page.getByLabel('4. 하고 싶은 말').fill('E2E 로 남긴 의견입니다');
  await page.getByRole('button', { name: '제출하기' }).click();
  await expect(page.getByRole('heading', { name: '응답이 제출되었습니다' })).toBeVisible();

  // 목록에서 응답 완료로 바뀌고, 다시 들어가도 완료 화면
  await page.goto('/surveys');
  await expect(page.getByRole('row').filter({ hasText: title }).getByText('응답 완료').first()).toBeVisible();
  await page.goto(`/surveys/${survey.id}`);
  await expect(page.getByRole('heading', { name: '응답이 제출되었습니다' })).toBeVisible();
  await respondentContext.close();

  // ── 관리자: 결과 화면 ──
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await loginViaUi(adminPage, 'admin');
  await adminPage.goto(`/admin/surveys/${survey.id}/results`);
  await expect(adminPage.getByRole('heading', { name: title })).toBeVisible();
  await expect(adminPage.getByRole('heading', { name: '1건', exact: true })).toBeVisible(); // 총 응답
  await expect(adminPage.getByRole('heading', { name: '4.00점' })).toBeVisible(); // 척도 전체 평균
  await expect(adminPage.getByText('1명 · 100.0%').first()).toBeVisible(); // 과정 B
  await expect(adminPage.getByText('0명 · 0.0%').first()).toBeVisible(); // 과정 A (0건 보기도 표시)

  await adminPage.getByText('응답 원문 1건').click();
  await expect(adminPage.getByText('E2E 로 남긴 의견입니다')).toBeVisible();
  await adminContext.close();
  await admin.dispose();
});
