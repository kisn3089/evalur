import { expect, test } from '@playwright/test';
import { apiAs, loginViaUi } from './helpers';

const resetOrder = async () => {
  const admin = await apiAs('admin');
  expect((await admin.put('/api/admin/settings/llm', { data: { providerOrder: ['claude', 'openai'] } })).status()).toBe(200);
  await admin.dispose();
};

/** F-SUM-3: LLM Provider 우선순위를 화면에서 바꾸고 저장하면 유지된다. 앞뒤로 기본 순서(Claude 우선)로 맞춘다. */
test.describe('LLM 우선순위 설정', () => {
  test.beforeEach(resetOrder);
  test.afterEach(resetOrder);

  test('ChatGPT 를 1순위로 올려 저장하면 새로고침 후에도 유지', async ({ page }) => {
    await loginViaUi(page, 'admin');
    await page.goto('/admin/settings');

    const items = page.getByRole('listitem');
    await expect(items.first()).toContainText('Claude (Anthropic)');

    await page.getByRole('button', { name: 'ChatGPT (OpenAI) 우선순위 올리기' }).click();
    await expect(items.first()).toContainText('ChatGPT (OpenAI)');
    await page.getByRole('button', { name: '저장' }).click();
    // Toast 문구는 스크린리더용 live region 에도 들어가므로 첫 번째만 본다
    await expect(page.getByText('LLM 우선순위를 저장했습니다.').first()).toBeVisible();

    await page.reload();
    await expect(page.getByRole('listitem').first()).toContainText('ChatGPT (OpenAI)');
  });
});
