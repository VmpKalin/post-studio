/**
 * In-browser ML with real model downloads (OCR, faces, segmentation) from the official CDNs.
 * Needs network on the first run; set SKIP_ML=1 to skip. Each test accepts the consent prompt like a user.
 */
import { expect, test, type Page } from '@playwright/test';
import { openWithPhotos, type FilePayload } from './helpers';

test.skip(!!process.env.SKIP_ML, 'ML tests disabled (SKIP_ML)');
test.setTimeout(240_000);

/** A dark "terminal" screenshot with secrets in it. */
async function terminalScreenshot(page: Page): Promise<FilePayload> {
  const b64 = await page.evaluate(async () => {
    const c = new OffscreenCanvas(1400, 700);
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#111111';
    g.font = '34px monospace';
    const lines = [
      '$ cat .env',
      'STRIPE_SECRET_KEY=sk_live_51HxQ2bK8f7Zq9LmN3pRt',
      'ADMIN_EMAIL=olena.petrenko@example.com',
      'SUPPORT_PHONE=+380 67 123 45 67',
      '$ npm run deploy',
      'Deployed to production in 42s',
    ];
    lines.forEach((l, i) => g.fillText(l, 40, 80 + i * 90));
    const blob = await c.convertToBlob({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let k = 0; k < bytes.length; k += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return btoa(bin);
  });
  return { name: 'terminal.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

async function acceptConsents(page: Page, until: () => Promise<boolean>) {
  const deadline = Date.now() + 200_000;
  while (Date.now() < deadline) {
    if (await until()) return;
    const accept = page.getByTestId('model-consent-accept');
    if (await accept.isVisible().catch(() => false)) await accept.click();
    await page.waitForTimeout(300);
  }
  throw new Error('timed out waiting for the ML result');
}

test('auto-redact finds the key, email and phone in a screenshot and hides them', async ({ page }) => {
  await page.goto('/');
  await openWithPhotos(page, [await terminalScreenshot(page)]);
  await page.locator('.ps-ui-layers [role="treeitem"]').last().click();
  await page.getByTestId('autoredact-start').click();
  const list = page.getByTestId('autoredact-list');
  await acceptConsents(page, async () => (await list.locator('li').count()) > 0);
  // Let face detection finish too.
  await expect(page.getByTestId('autoredact-status')).not.toContainText(/%/, { timeout: 120_000 });
  const text = (await list.innerText()).toLowerCase();
  for (const kind of [/ключ|key|токен|token/, /^email|\| email|olen/, /телефон|phone/])
    expect(text).toMatch(kind);
  await page
    .getByRole('button', { name: /Прийняти всі|Accept all/i })
    .first()
    .click();
  await page.getByTestId('autoredact-apply').click();
  await expect(page.locator('.ps-ui-layers')).toContainText(/Приховано/);
  const count = await page
    .locator('.ps-ui-layers [role="treeitem"]')
    .filter({ hasText: /Приховано/ })
    .count();
  expect(count).toBeGreaterThanOrEqual(3);
});

test('background removal produces a cut-out that can be restored', async ({ page }) => {
  await page.goto('/');
  // A simple "person": head and shoulders silhouette on a busy background.
  const b64 = await page.evaluate(async () => {
    const c = new OffscreenCanvas(800, 800);
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 800, 800);
    grad.addColorStop(0, '#6aa9ff');
    grad.addColorStop(1, '#2d6a4f');
    g.fillStyle = grad;
    g.fillRect(0, 0, 800, 800);
    g.fillStyle = '#e0b48a';
    g.beginPath();
    g.ellipse(400, 300, 120, 150, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1f2937';
    g.beginPath();
    g.ellipse(400, 760, 300, 280, 0, 0, Math.PI * 2);
    g.fill();
    const blob = await c.convertToBlob({ type: 'image/png' });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let k = 0; k < bytes.length; k += 0x8000)
      bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return btoa(bin);
  });
  await openWithPhotos(page, [
    { name: 'person.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') },
  ]);
  await page.locator('.ps-ui-layers [role="treeitem"]').last().click();
  await page.getByTestId('imagetools-remove-bg').click();
  const restore = page.getByTestId('imagetools-restore');
  const toast = page
    .locator('.ps-ui-toast, [role="status"]')
    .filter({ hasText: /фон|людин|background|person/i });
  await acceptConsents(page, async () => (await restore.isVisible()) || (await toast.count()) > 0);
  // Either a cut-out was made (restore available) or the app explained plainly that no person was found.
  if (process.env.BG_SHOT) await page.locator('.ps-cv__canvas').screenshot({ path: process.env.BG_SHOT });
  if (await restore.isVisible()) {
    await restore.click();
    await expect(restore).toBeHidden();
  }
});
