import { expect, test } from '@playwright/test';
import { adminSurveyPageSchema, SURVEY_LIST_PAGE_SIZE } from '@survey/shared';
import { apiAs, loginViaUi, uniqueTitle } from './helpers';

/** F-SVY-5: 설문이 한 페이지(20건)를 넘으면 표 아래 페이지 번호로 이동하고, 없는 페이지는 마지막 페이지로 보낸다. */
test('관리자 설문 목록은 ?page= 로 페이지를 나눈다', async ({ page }) => {
  // 2페이지가 생길 만큼만 작성 중 설문을 채운다 (이미 충분하면 만들지 않아 반복 실행해도 같다)
  const admin = await apiAs('admin');
  const { total } = adminSurveyPageSchema.parse(await (await admin.get('/api/admin/surveys')).json());
  for (let i = total; i <= SURVEY_LIST_PAGE_SIZE; i += 1) {
    const created = await admin.post('/api/admin/surveys', {
      data: { title: uniqueTitle('페이지네이션'), description: '', questions: [{ type: 'text', title: '의견', required: false }] },
    });
    expect(created.status()).toBe(201);
  }
  await admin.dispose();

  await loginViaUi(page, 'admin');
  const nav = page.getByRole('navigation', { name: '설문 목록 페이지' });
  await expect(nav).toBeVisible();
  // "2페이지"와 "다음 페이지"가 같은 주소라 다음 페이지 버튼으로 이동한다 (Astryx 기본 aria-label)
  await nav.getByRole('link', { name: 'Go to next page' }).click();
  await expect(page).toHaveURL(/\/admin\/surveys\?page=2$/);
  await expect(page.getByRole('table')).toBeVisible();

  await page.goto('/admin/surveys?page=99999');
  await expect(page).toHaveURL(/\/admin\/surveys\?page=\d+$/);
  await expect(page).not.toHaveURL(/page=99999/);
});
