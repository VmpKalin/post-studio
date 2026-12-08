/**
 * End-to-end checks for Phases 3 to 6: image tools, AI (mocked provider), animation export, templates,
 * brand kit and batch mode. Tests that need real model downloads live in ml.spec.ts.
 */
import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { canvasHasContent, downloadBytes, makePhotos, openWithPhotos } from './helpers';

async function menu(page: Page, id: string) {
  await page.getByTestId('smart-menu').click();
  await page.getByTestId(`menu-${id}`).click();
}

/** Select a layer by its name in the layers panel and read the text of the selected text layer. */
async function textOfLayer(page: Page, name: RegExp): Promise<string> {
  await page.locator('.ps-ui-layers [role="treeitem"]').filter({ hasText: name }).first().click();
  return page.locator('.ps-ui-props__textarea').inputValue();
}

async function selectFirstImage(page: Page) {
  await page.keyboard.press('Escape');
  const item = page.locator('.ps-ui-layers [role="treeitem"]').last();
  await item.click();
}

const layerNames = (page: Page) => page.locator('.ps-ui-layers').innerText();

test.describe('Phase 3: image tools', () => {
  test('auto-enhance, title placement, palette and 2x upscale', async ({ page }) => {
    await page.goto('/');
    // A small photo shown full width needs upscaling (source smaller than the artboard).
    const photos = await makePhotos(page, 1, 480, 360);
    await openWithPhotos(page, photos);
    await selectFirstImage(page);

    await page.getByTestId('imagetools-enhance').click();
    await expect(page.getByRole('button', { name: /Скасувати/ })).toBeEnabled();

    await expect(page.getByTestId('imagetools-upscale')).toBeVisible();
    await page.getByTestId('imagetools-upscale').click();
    await expect(page.getByTestId('imagetools-restore')).toBeVisible({ timeout: 30_000 });

    await page.getByTestId('imagetools-find-title').click();
    await page.getByTestId('imagetools-place-title').click({ timeout: 20_000 });
    await expect.poll(() => layerNames(page)).toMatch(/Текст|заголовок|Title/i);
  });
});

test.describe('Phase 4: AI with own key (mocked provider)', () => {
  test('settings store and delete the key in this browser only', async ({ page }) => {
    await page.goto('/');
    await menu(page, 'ai-settings');
    await page.getByTestId('ai-key-input-anthropic').fill('sk-ant-test-key');
    await page.getByTestId('ai-key-input-anthropic').press('Enter');
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('ps.ai.key.anthropic')))
      .toBe('sk-ant-test-key');
    await page.getByTestId('ai-delete-key-anthropic').click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ps.ai.key.anthropic'))).toBeNull();
  });

  test('caption assistant shows what is sent, then fills titles, post and hashtags', async ({ page }) => {
    const bodies: string[] = [];
    await page.route('https://api.anthropic.com/**', async (route) => {
      bodies.push(route.request().postData() ?? '');
      const json = JSON.stringify({
        titles: ['Три уроки з релізу', 'Що ми змінили в CI', 'Швидший деплой'],
        post: 'Короткий текст посту без емодзі 🚀',
        hashtags: ['#devops', 'ci'],
      });
      const ev = (type: string, data: object) =>
        `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
      const body =
        ev('message_start', {
          message: {
            id: 'msg_test',
            type: 'message',
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 1 },
          },
        }) +
        ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) +
        ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: json } }) +
        ev('content_block_stop', { index: 0 }) +
        ev('message_delta', {
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 40 },
        }) +
        ev('message_stop', {});
      await route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
    });

    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('ps.ai.key.anthropic', 'sk-ant-test-key'));
    const photos = await makePhotos(page, 2);
    await openWithPhotos(page, photos);

    await menu(page, 'ai-caption');
    await page.getByTestId('ai-note').fill('Реліз нової версії CI');
    await page.getByTestId('ai-generate').click();
    // Nothing is sent before the preview is confirmed.
    await expect(page.getByTestId('ai-send-preview')).toBeVisible();
    expect(bodies).toHaveLength(0);
    await expect(page.getByTestId('ai-preview-prompt')).toContainText('Реліз нової версії CI');
    await page.getByTestId('ai-preview-send').click();

    await expect(page.getByTestId('ai-titles')).toContainText('Три уроки з релізу');
    await expect(page.getByTestId('ai-post-text')).not.toHaveValue(/🚀/);
    expect(bodies).toHaveLength(1);
    const sent = JSON.parse(bodies[0]!) as { model: string; messages: { content: { type: string }[] }[] };
    expect(sent.model).toBe('claude-opus-5-5');
    expect(sent.messages[0]!.content.some((c) => c.type === 'image')).toBe(true);
  });

  test('make a post from these photos works without a key', async ({ page }) => {
    await page.goto('/');
    const photos = await makePhotos(page, 4);
    await openWithPhotos(page, photos);
    await menu(page, 'ai-make-post');
    await expect.poll(() => layerNames(page), { timeout: 20_000 }).toMatch(/Нікнейм/);
    expect(await textOfLayer(page, /Нікнейм/)).toContain('@adevblogi');
    await expect.poll(() => canvasHasContent(page)).toBe(true);
  });
});

test.describe('Phase 5: animation', () => {
  test('timeline opens and a GIF and WebM export', async ({ page }) => {
    await page.goto('/');
    const photos = await makePhotos(page, 1);
    await openWithPhotos(page, photos);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+T');
    await expect(page.getByTestId('animation-timeline')).toBeVisible();

    for (const format of ['GIF', 'WEBM'] as const) {
      await menu(page, 'animation-export');
      await page.getByRole('button', { name: format, exact: true }).click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 90_000 }),
        page.getByTestId('video-export-run').click(),
      ]);
      const bytes = await downloadBytes(download);
      if (format === 'GIF') expect(bytes.subarray(0, 6).toString('latin1')).toMatch(/^GIF8[79]a$/);
      else expect(bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3'); // EBML header
      expect(bytes.length).toBeGreaterThan(2000);
    }
  });
});

test.describe('Phase 6: templates, brand kit, batch', () => {
  test('code snippet card from pasted code', async ({ page }) => {
    await page.goto('/');
    await menu(page, 'templates-gallery');
    await page.getByTestId('tpl-card-code').click();
    await page
      .getByTestId('tpl-text-code')
      .fill('export function add(a: number, b: number): number {\n  return a + b; // sum\n}');
    await page.getByTestId('tpl-create').click();
    await expect.poll(() => canvasHasContent(page)).toBe(true);
    await expect.poll(() => layerNames(page)).toMatch(/TypeScript/);
    await page.keyboard.press('ControlOrMeta+e');
    const preview = page.getByRole('img', { name: /Попередній перегляд|Preview/i });
    await page.waitForTimeout(500);
    await expect(preview).toHaveScreenshot('template-code-card.png');
  });

  test('brand kit is saved locally and applied to new posts', async ({ page }) => {
    await page.goto('/');
    await menu(page, 'templates-brand-kit');
    await page.getByTestId('brand-handle').fill('@brandtest');
    await page.getByTestId('brand-save').click();
    await expect
      .poll(() => page.evaluate(() => Object.values(localStorage).some((v) => v.includes('@brandtest'))))
      .toBe(true);
    await menu(page, 'templates-gallery');
    await page.getByTestId('tpl-card-quote').click();
    await page.getByTestId('tpl-create').click();
    await expect.poll(() => layerNames(page)).toMatch(/Нікнейм/);
    expect(await textOfLayer(page, /Нікнейм/)).toContain('@brandtest');
  });

  test('batch mode exports one design per photo as a zip', async ({ page }) => {
    await page.goto('/');
    const photos = await makePhotos(page, 3);
    await menu(page, 'templates-batch');
    await page.getByRole('dialog').getByRole('combobox').first().selectOption('screenshot');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('batch-photos').click();
    await (await chooser).setFiles(photos);
    await page.getByTestId('batch-titles').fill('Перший\nДругий\nТретій');
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 90_000 }),
      page.getByTestId('batch-generate').click(),
    ]);
    const files = unzipSync(new Uint8Array(await downloadBytes(download)));
    expect(Object.keys(files)).toHaveLength(3);
  });
});
