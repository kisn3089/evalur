import { expect, test } from '@playwright/test';
import { type AdminSurveyListItem, adminSurveyPageSchema, PAGE_SIZE_MAX } from '@survey/shared';
import { apiAs, loginViaUi } from './helpers';

/** F-SVY-3: 응답이 있는 설문은 문항 구조가 읽기 전용이고, 제목·설명은 고칠 수 있다. */
test('응답이 있는 설문의 편집 화면은 문항이 잠긴다', async ({ page }) => {
  const admin = await apiAs('admin');
  // 반복 실행으로 설문이 쌓이면 시드 샘플이 뒤 페이지로 밀리므로 페이지를 넘기며 찾는다
  let locked: AdminSurveyListItem | undefined;
  for (let page = 1; !locked; page += 1) {
    const res = await admin.get(`/api/admin/surveys?page=${page}&pageSize=${PAGE_SIZE_MAX}`);
    const list = adminSurveyPageSchema.parse(await res.json());
    locked = list.items.find((s) => s.responseCount > 0);
    if (page * list.pageSize >= list.total) break;
  }
  expect(locked, '응답이 있는 설문(시드 샘플)이 필요합니다').toBeDefined();
  await admin.dispose();
  if (!locked) return;

  await loginViaUi(page, 'admin');
  await page.goto(`/admin/surveys/${locked.id}/edit`);
  await expect(page.getByText(/응답이 \d+건 있어 문항 구조를 수정할 수 없습니다/)).toBeVisible();

  // 문항 입력은 비활성, 문항 추가 버튼 없음
  await expect(page.getByLabel('문항 제목').first()).toBeDisabled();
  await expect(page.getByRole('button', { name: '문항 추가' })).toHaveCount(0);
  // 제목은 편집 가능
  await expect(page.getByLabel('설문 제목')).toBeEditable();
});
