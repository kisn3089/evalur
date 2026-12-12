import { expect, test } from '@playwright/test';
import { loginViaUi } from './helpers';

/** F-AUTH-2·3: 같은 앱 안에서 역할별 화면·메뉴 구분. 실제 차단은 api Guard 이고 화면은 리다이렉트로 따른다. */
test.describe('역할별 접근', () => {
  test('비로그인으로 관리자 화면에 들어가면 로그인 화면으로 (next 유지)', async ({ page }) => {
    await page.goto('/admin/surveys');
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fsurveys/);
    await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
  });

  test('응답자는 관리자 메뉴가 없고, 관리자 주소로 들어가면 응답자 화면으로 이동', async ({ page }) => {
    await loginViaUi(page, 'respondent');
    await expect(page.getByRole('link', { name: '설문 참여' })).toBeVisible();
    await expect(page.getByRole('link', { name: '설문 관리' })).toHaveCount(0);

    await page.goto('/admin/surveys');
    await expect(page).toHaveURL(/\/surveys$/);
    await page.goto('/admin/settings');
    await expect(page).toHaveURL(/\/surveys$/);
  });

  test('응답자 세션으로 관리자 API 를 직접 호출하면 403', async ({ page }) => {
    await loginViaUi(page, 'respondent');
    const res = await page.request.get('/api/admin/surveys');
    expect(res.status()).toBe(403);
    expect((await res.json()).code).toBe('FORBIDDEN');
  });

  test('관리자는 설문 관리·미리보기·설정 메뉴를 본다', async ({ page }) => {
    await loginViaUi(page, 'admin');
    for (const name of ['설문 관리', '응답 화면 미리보기', '설정']) {
      await expect(page.getByRole('link', { name })).toBeVisible();
    }
  });

  test('로그아웃하면 로그인 화면으로, 보호 화면은 다시 막힌다', async ({ page }) => {
    await loginViaUi(page, 'respondent');
    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/surveys');
    await expect(page).toHaveURL(/\/login/);
  });
});
