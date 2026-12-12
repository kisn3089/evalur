import { adminSurveyDetailSchema, type AssistantStreamEvent, llmSettingsViewSchema } from '@survey/shared';
import { expect, test } from '@playwright/test';
import { apiAs, createPublishedSurvey, loginViaUi, uniqueTitle } from './helpers';

/** 활성 Provider(키가 등록된 Provider)가 있는지. 키가 없는 환경과 키를 넣은 환경 모두에서 돌도록 분기한다. */
async function hasActiveProvider() {
  const admin = await apiAs('admin');
  const res = await admin.get('/api/admin/settings/llm');
  expect(res.status()).toBe(200);
  const view = llmSettingsViewSchema.parse(await res.json());
  await admin.dispose();
  return view.activeOrder.length > 0;
}

/** F-AST-1 편집 어시스턴트 화면. LLM 을 실제로 부르지 않는 범위만 검증한다. */
test.describe('편집 어시스턴트', () => {
  test('LLM 키가 없으면 채팅을 가리고 안내를 띄우며, 입력창에 포커스할 수 없다', async ({ page }) => {
    test.skip(await hasActiveProvider(), 'LLM 키가 등록된 환경이라 키 없음 화면을 볼 수 없음');
    let messageCalls = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/admin/assistant/messages')) messageCalls += 1;
    });

    await loginViaUi(page, 'admin');
    await page.goto('/admin/assistant');

    await expect(page.getByRole('heading', { name: 'LLM API 키 등록이 필요합니다' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'LLM 설정 보기' })).toHaveAttribute('href', '/admin/settings');

    // inert 하위는 접근성 트리에서 빠져 getByRole 로 찾을 수 없다. DOM 으로 찾아 포커스를 시도한다.
    const composer = page.locator('[aria-label="Message input"]');
    await expect(composer).toHaveCount(1);
    await composer.focus();
    await expect(composer).not.toBeFocused();
    expect(messageCalls).toBe(0);
  });

  test('키가 있으면 편집 화면의 링크로 들어와 대상 설문이 정해진다', async ({ page }) => {
    test.skip(!(await hasActiveProvider()), 'LLM 키가 없는 환경');
    const admin = await apiAs('admin');
    const title = uniqueTitle('어시스턴트 대상');
    const survey = await createPublishedSurvey(admin, {
      title,
      description: '',
      questions: [{ type: 'text', title: '자유 의견', required: false }],
    });
    await admin.dispose();

    await loginViaUi(page, 'admin');
    await page.goto(`/admin/surveys/${survey.id}/edit`);
    await page.getByRole('link', { name: '어시스턴트로 수정' }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/assistant\\?surveyId=${survey.id}$`));
    await expect(page.getByText('편집 가능').first()).toBeVisible();
    await expect(page.getByRole('button', { name: `id ${survey.id}인 설문의 1번째 문항에서 3번 보기 지워줘` })).toBeVisible();
  });

  test('대화는 다른 화면에 다녀오거나 새로고침해도 남고, 로그아웃하면 사라진다', async ({ page }) => {
    test.skip(!(await hasActiveProvider()), 'LLM 키가 없는 환경');
    const reply = `현재 설문은 문항 1개입니다 ${uniqueTitle('r')}`;
    // LLM 을 부르지 않도록 스트림 응답을 대신 돌려준다 (저장·복원은 화면 상태만의 문제)
    const events: AssistantStreamEvent[] = [
      { type: 'text-delta', delta: reply },
      { type: 'result', intent: 'info' },
      { type: 'done', provider: null, model: null },
    ];
    await page.route('**/api/admin/assistant/messages', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
      }),
    );

    await loginViaUi(page, 'admin');
    await page.goto('/admin/assistant');
    const question = `문항이 몇 개야? ${uniqueTitle('q')}`;
    const composer = page.locator('[aria-label="Message input"]');
    await composer.fill(question);
    await composer.press('Enter');
    await expect(page.getByText(reply)).toBeVisible();

    // 사이드 메뉴로 다른 화면에 갔다가 돌아온다 (클라이언트 이동 → 컴포넌트가 다시 마운트됨)
    await page.getByRole('link', { name: '설문 관리' }).click();
    await expect(page).toHaveURL(/\/admin\/surveys$/);
    await page.getByRole('link', { name: '편집 어시스턴트' }).click();
    await expect(page.getByText(question)).toBeVisible();
    await expect(page.getByText(reply)).toBeVisible();

    await page.reload();
    await expect(page.getByText(reply)).toBeVisible();

    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await loginViaUi(page, 'admin');
    await page.goto('/admin/assistant');
    await expect(page.getByText('기존 설문을 채팅으로 고쳐 보세요').first()).toBeVisible();
    await expect(page.getByText(question)).toHaveCount(0);
  });

  test('적용하면 구분선으로 닫히고, 새 대화로 대화를 비운다', async ({ page }) => {
    test.skip(!(await hasActiveProvider()), 'LLM 키가 없는 환경');
    const admin = await apiAs('admin');
    const created = await createPublishedSurvey(admin, {
      title: uniqueTitle('어시스턴트 구분선'),
      description: '',
      questions: [{ type: 'text', title: '자유 의견', required: false }],
    });
    // 게시하면서 updatedAt 이 바뀌므로 적용 기준값은 다시 읽어 온다
    const survey = adminSurveyDetailSchema.parse(await (await admin.get(`/api/admin/surveys/${created.id}`)).json());
    await admin.dispose();
    const newTitle = uniqueTitle('바뀐 제목');
    // 실제 서버가 검증·저장하도록 변경안은 진짜 형식으로, 스트림만 대신 돌려준다
    const events: AssistantStreamEvent[] = [
      { type: 'context', survey: { id: survey.id, title: survey.title, status: survey.status, isLocked: false, responseCount: 0, updatedAt: survey.updatedAt } },
      { type: 'text-delta', delta: '제목을 바꿉니다.' },
      {
        type: 'result',
        intent: 'edit',
        plan: {
          surveyId: survey.id,
          baseUpdatedAt: survey.updatedAt,
          operations: [{ op: 'meta.update', title: newTitle }],
          changes: [{ kind: 'meta.title', before: survey.title, after: newTitle }],
          warnings: [],
        },
      },
      { type: 'done', provider: null, model: null },
    ];
    await page.route('**/api/admin/assistant/messages', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
      }),
    );

    await loginViaUi(page, 'admin');
    await page.goto(`/admin/assistant?surveyId=${survey.id}`);
    const newChat = page.getByRole('button', { name: '새 대화' });
    await expect(newChat).toBeDisabled();

    const composer = page.locator('[aria-label="Message input"]');
    await composer.fill(`제목을 "${newTitle}"로 바꿔줘`);
    await composer.press('Enter');
    await page.getByRole('button', { name: '적용', exact: true }).click();
    await expect(page.getByText(`설문 #${survey.id}에 적용했습니다 (변경 1건).`).first()).toBeVisible();
    await expect(page.getByText('적용 완료')).toBeVisible();
    await expect(page.getByRole('button', { name: '적용', exact: true })).toHaveCount(0);

    // 새로고침해도 구분선과 닫힌 카드가 그대로다
    await page.reload();
    await expect(page.getByText('적용 완료')).toBeVisible();
    await expect(page.getByRole('button', { name: '적용', exact: true })).toHaveCount(0);

    await newChat.click();
    await expect(page.getByText('기존 설문을 채팅으로 고쳐 보세요').first()).toBeVisible();
    await expect(page.getByText('적용 완료')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('기존 설문을 채팅으로 고쳐 보세요').first()).toBeVisible();
  });
});
