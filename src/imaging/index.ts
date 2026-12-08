/**
 * Imaging: pure pixel operations plus the worker client for image adjustments.
 * Pure functions work on ImageData-like objects and are unit tested; `adjustPixels` moves the
 * adjustment work into a module worker and falls back to the main thread when Worker is unavailable.
 */
import type { ImageAdjustments } from '@/core/types';
import { applyAdjustments } from './adjust';
import { RpcClient } from './rpc';

export type { ImageDataLike } from './types';
export { applyAdjustments, isIdentityAdjustments, buildChannelLuts, saturate, sharpen } from './adjust';
export { blurImageData, boxBlurH, boxBlurV, boxRadiiForSigma } from './blur';
export { pixelateImageData } from './pixelate';
export { RpcClient, exposeRpc } from './rpc';

/** Message payload of the `adjust` worker method. */
export interface AdjustPayload {
  buffer: ArrayBuffer;
  width: number;
  height: number;
  adj: ImageAdjustments;
}

let client: RpcClient | null = null;

function getClient(): RpcClient | null {
  if (typeof Worker === 'undefined') return null;
  if (!client) {
    client = new RpcClient(
      () => new Worker(new URL('./adjust.worker.ts', import.meta.url), { type: 'module' }),
    );
  }
  return client.broken ? null : client;
}

/**
 * Adjust pixels. With a worker the buffer of `img` is transferred (img becomes detached) and a new
 * ImageData is returned; without one the work happens in place on the main thread.
 */
export async function adjustPixels(img: ImageData, adj: ImageAdjustments): Promise<ImageData> {
  const c = getClient();
  if (c) {
    const { width, height } = img;
    const buffer = img.data.buffer as ArrayBuffer;
    try {
      const payload: AdjustPayload = { buffer, width, height, adj };
      const out = await c.call<ArrayBuffer>('adjust', payload, [buffer]);
      return new ImageData(new Uint8ClampedArray(out), width, height);
    } catch {
      // Worker failed. If the buffer was not transferred we can still do the work here.
      if (img.data.byteLength === 0) throw new Error('Adjustment worker failed');
    }
  }
  applyAdjustments(img, adj);
  return img;
}
