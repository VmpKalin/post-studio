import { expect, test } from '@playwright/test';

/**
 * Performance budget: importing 20 photos of 12 MP must not freeze the UI.
 * Measures the longest main-thread task during import (PerformanceObserver "longtask").
 */
test('import 20 photos of 12 MP without freezing the UI', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  const files = await page.evaluate(async () => {
    const out: { name: string; b64: string }[] = [];
    for (let i = 0; i < 20; i++) {
      const c = new OffscreenCanvas(4000, 3000);
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, 4000, 3000);
      grad.addColorStop(0, `hsl(${i * 18} 70% 55%)`);
      grad.addColorStop(1, `hsl(${i * 18 + 90} 60% 30%)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, 4000, 3000);
      for (let k = 0; k < 40; k++) {
        g.fillStyle = `hsla(${k * 9} 80% 60% / 0.5)`;
        g.fillRect((k * 97) % 3600, (k * 61) % 2700, 400, 300);
      }
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = '';
      for (let j = 0; j < bytes.length; j += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
      out.push({ name: `big-${i + 1}.jpg`, b64: btoa(bin) });
    }
    return out;
  });

  await page.evaluate(() => {
    const w = window as unknown as { __longTasks: number[] };
    w.__longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longTasks.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
  });

  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-pick').click();
  const t0 = Date.now();
  await (
    await chooser
  ).setFiles(
    files.map((f) => ({ name: f.name, mimeType: 'image/jpeg', buffer: Buffer.from(f.b64, 'base64') })),
  );
  await page.waitForFunction(() => document.querySelectorAll('.ps-ui-strip__canvas').length >= 20, null, {
    timeout: 120_000,
  });
  // Let thumbnails and autosave settle.
  await page.waitForTimeout(2000);
  const elapsed = Date.now() - t0;
  const tasks = await page.evaluate(() => (window as unknown as { __longTasks: number[] }).__longTasks);
  const longest = Math.max(0, ...tasks);
  const total = tasks.reduce((a, b) => a + b, 0);
  console.log(
    `import 20x12MP: ${elapsed} ms, long tasks: ${tasks.length}, longest ${longest.toFixed(0)} ms, total ${total.toFixed(0)} ms`,
  );
  // A single task over 500 ms is a visible freeze.
  expect(longest).toBeLessThan(500);
});
