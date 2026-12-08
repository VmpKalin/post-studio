import { expect, test } from '@playwright/test';
import { unzipSync } from 'fflate';
import { canvasHasContent, downloadBytes, makePhotos, openWithPhotos, pngSize } from './helpers';

test.describe('core flows', () => {
  test('open image, redact, add text, apply frame, export PNG', async ({ page }) => {
    await page.goto('/');
    const photos = await makePhotos(page, 1);
    await openWithPhotos(page, photos);
    await expect.poll(() => canvasHasContent(page)).toBe(true);

    const canvas = page.locator('.ps-cv__canvas');
    const box = (await canvas.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    // Redact: K, then drag a box over the lower part of the photo.
    await page.keyboard.press('Escape');
    await page.keyboard.press('k');
    await page.mouse.move(cx - 150, cy + 60);
    await page.mouse.down();
    await page.mouse.move(cx + 120, cy + 110, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('.ps-ui-layers')).toContainText(/Приховано|Redact/i);

    // Text: T, click, type, commit with Escape.
    await page.keyboard.press('Escape');
    await page.keyboard.press('t');
    await page.mouse.click(cx - 120, cy - 120);
    const editor = page.locator('textarea.ps-cv-text');
    await expect(editor).toBeVisible();
    await editor.fill('Привіт, PostStudio');
    await editor.press('Escape');
    await expect(editor).toHaveCount(0);

    // Frame: deselect so the artboard panel shows, then apply the dark preset.
    await page.keyboard.press('v');
    await page.keyboard.press('Escape');
    await page.getByTestId('frame-preset-dark').click();

    // Export PNG.
    await page.keyboard.press('ControlOrMeta+e');
    const downloadBtn = page.getByTestId('export-download');
    await expect(downloadBtn).toBeEnabled();
    // Golden image: frame, redaction and text rendered together.
    const preview = page.getByRole('img', { name: /Попередній перегляд|Preview/i });
    await page.waitForTimeout(400);
    await expect(preview).toHaveScreenshot('frame-redact-text.png');
    const [download] = await Promise.all([page.waitForEvent('download'), downloadBtn.click()]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    const bytes = await downloadBytes(download);
    const size = pngSize(bytes);
    expect(size.width).toBeGreaterThan(500);
    expect(size.height).toBeGreaterThan(500);
    expect(bytes.length).toBeGreaterThan(10_000);
  });

  test('drop 5 photos, pick a collage variant, export the carousel zip', async ({ page }) => {
    await page.goto('/');
    const photos = await makePhotos(page, 5);
    await openWithPhotos(page, photos);

    await page.keyboard.press('Escape');
    const variant = page.getByTestId('collage-variant-0');
    await expect(variant).toBeVisible();
    await expect(page.getByTestId('collage-variant-5')).toBeVisible();
    await variant.click();
    await expect.poll(() => canvasHasContent(page)).toBe(true);

    // Golden image of the applied collage (artboard export preview is independent of the viewport size).
    await page.keyboard.press('ControlOrMeta+e');
    const preview = page.getByRole('img', { name: /Попередній перегляд|Preview/i });
    await expect(preview).toBeVisible();
    await page.waitForTimeout(400);
    await expect(preview).toHaveScreenshot('collage-variant-0.png');

    await page.getByTestId('export-which-all').check();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-download').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.zip$/);
    const files = unzipSync(new Uint8Array(await downloadBytes(download)));
    const names = Object.keys(files).sort();
    expect(names.length).toBe(5);
    for (const n of names) {
      expect(n).toMatch(/\.png$/);
      pngSize(Buffer.from(files[n]!));
    }
  });
});
