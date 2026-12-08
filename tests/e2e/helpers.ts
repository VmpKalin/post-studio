import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

export interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/**
 * Deterministic test photos, drawn in the page with OffscreenCanvas (no fixtures in the repo).
 * Each photo has a gradient, a few shapes and a line of "secret" text, so redaction has something to cover.
 */
export async function makePhotos(page: Page, count: number, w = 1200, h = 900): Promise<FilePayload[]> {
  const encoded = await page.evaluate(
    async ({ count, w, h }) => {
      const out: string[] = [];
      for (let i = 0; i < count; i++) {
        const c = new OffscreenCanvas(i % 2 ? h : w, i % 2 ? w : h);
        const g = c.getContext('2d')!;
        const hue = (i * 67) % 360;
        const grad = g.createLinearGradient(0, 0, c.width, c.height);
        grad.addColorStop(0, `hsl(${hue} 70% 55%)`);
        grad.addColorStop(1, `hsl(${(hue + 60) % 360} 60% 30%)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = 'rgba(255,255,255,0.85)';
        g.beginPath();
        g.arc(c.width * 0.62, c.height * 0.4, Math.min(c.width, c.height) * 0.18, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#111';
        g.fillRect(c.width * 0.08, c.height * 0.72, c.width * 0.6, c.height * 0.08);
        g.fillStyle = '#fff';
        g.font = `${Math.round(c.height * 0.05)}px sans-serif`;
        g.fillText(`token-${i}: sk-test-1234`, c.width * 0.1, c.height * 0.775);
        const blob = await c.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let k = 0; k < bytes.length; k += 0x8000)
          bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
        out.push(btoa(bin));
      }
      return out;
    },
    { count, w, h },
  );
  return encoded.map((b64, i) => ({
    name: `photo-${i + 1}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(b64, 'base64'),
  }));
}

/** Open the editor on a clean profile and import files through the empty-state picker. */
export async function openWithPhotos(page: Page, files: FilePayload[]): Promise<void> {
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-pick').click();
  await (await chooser).setFiles(files);
  // One artboard per photo; wait until the strip shows them all.
  await page.waitForFunction(
    (n) => document.querySelectorAll('.ps-ui-strip__canvas').length >= n,
    files.length,
  );
}

/** Width and height from a PNG IHDR chunk. */
export function pngSize(buf: Buffer): { width: number; height: number } {
  const sig = buf.subarray(0, 8).toString('hex');
  if (sig !== '89504e470d0a1a0a') throw new Error('not a PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

export async function downloadBytes(download: { path(): Promise<string | null> }): Promise<Buffer> {
  const p = await download.path();
  if (!p) throw new Error('download has no path');
  return readFile(p);
}

/** Count non-background pixels in a rectangle of the editor canvas (sanity check that something was drawn). */
export async function canvasHasContent(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.ps-cv__canvas');
    if (!c) return false;
    const g = c.getContext('2d');
    if (!g) return false;
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4 * 16) if (d[i]! > 0) n++;
    return n > 100;
  });
}
