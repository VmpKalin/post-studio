/**
 * Runtime cache of adjusted (and cropped) images, keyed by (assetId, quality, crop, adjustments).
 * Nothing is baked into the document; these pixels only live here.
 *
 * Editor path (sync): `getAdjusted` returns the cached result, or the latest result for the same
 * image and crop (stale while a slider moves), or null; on a miss it queues one worker job per
 * (asset, quality, crop) slot, coalescing rapid changes to the newest request.
 * Export path (async): `ensureAdjusted` awaits the exact result and the caller pins it.
 */
import type { ImageAdjustments, ImageLayer, Rect } from '@/core/types';
import { adjustPixels } from '@/imaging';
import { Lru } from './lru';
import { context2d, createCanvas, freeCanvas, type AnyCanvas } from './surfaces';
import type { SourceBitmap } from './source';

export interface AdjustedImage {
  image: ImageBitmap | AnyCanvas;
  width: number;
  height: number;
}

const cache = new Lru<AdjustedImage>(8, 512 * 1024 * 1024, (e) => {
  if ('close' in e.image) e.image.close();
  else freeCanvas(e.image);
});

/** slot -> key of the newest cached result for that slot. */
const lastBySlot = new Map<string, string>();
const inflight = new Map<string, Promise<boolean>>();
const slotBusy = new Set<string>();
const slotNext = new Map<string, Request>();
const listeners = new Map<string, Set<() => void>>();
const failed = new Set<string>();

interface Request {
  slot: string;
  key: string;
  source: ImageBitmap;
  crop: Rect;
  adj: ImageAdjustments;
}

function cropKey(c: Rect): string {
  return `${c.x.toFixed(5)},${c.y.toFixed(5)},${c.width.toFixed(5)},${c.height.toFixed(5)}`;
}

function adjKey(a: ImageAdjustments): string {
  return `${a.brightness},${a.contrast},${a.saturation},${a.warmth},${a.sharpen}`;
}

function makeRequest(layer: ImageLayer, src: SourceBitmap): Request {
  const slot = `${layer.assetId}|${src.quality}|${cropKey(layer.crop)}`;
  return {
    slot,
    key: `${slot}|${adjKey(layer.adjustments)}`,
    source: src.bitmap,
    crop: layer.crop,
    adj: layer.adjustments,
  };
}

/** Source pixel rect for a normalized crop, clamped to the bitmap. */
export function cropPixels(crop: Rect, bw: number, bh: number): Rect {
  const x0 = Math.min(bw - 1, Math.max(0, Math.floor(crop.x * bw)));
  const y0 = Math.min(bh - 1, Math.max(0, Math.floor(crop.y * bh)));
  const x1 = Math.max(x0 + 1, Math.min(bw, Math.ceil((crop.x + crop.width) * bw)));
  const y1 = Math.max(y0 + 1, Math.min(bh, Math.ceil((crop.y + crop.height) * bh)));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

async function compute(req: Request): Promise<AdjustedImage> {
  const r = cropPixels(req.crop, req.source.width, req.source.height);
  const canvas = createCanvas(r.width, r.height);
  const ctx = context2d(canvas);
  ctx.drawImage(req.source, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
  const pixels = ctx.getImageData(0, 0, r.width, r.height);
  const out = await adjustPixels(pixels, req.adj);
  if (typeof createImageBitmap === 'function') {
    freeCanvas(canvas);
    const bmp = await createImageBitmap(out);
    return { image: bmp, width: r.width, height: r.height };
  }
  ctx.putImageData(out, 0, 0);
  return { image: canvas, width: r.width, height: r.height };
}

function notify(slot: string): void {
  const set = listeners.get(slot);
  if (!set) return;
  listeners.delete(slot);
  set.forEach((cb) => cb());
}

function run(req: Request, coalesce: boolean): Promise<boolean> {
  if (coalesce) slotBusy.add(req.slot);
  const p = compute(req)
    .then((entry) => {
      cache.set(req.key, entry, entry.width * entry.height * 4);
      lastBySlot.set(req.slot, req.key);
      return true;
    })
    .catch(() => {
      failed.add(req.key);
      return false;
    })
    .finally(() => {
      inflight.delete(req.key);
      if (!coalesce) return;
      slotBusy.delete(req.slot);
      const next = slotNext.get(req.slot);
      slotNext.delete(req.slot);
      if (next && !cache.has(next.key) && !inflight.has(next.key) && !failed.has(next.key)) run(next, true);
      notify(req.slot);
    });
  inflight.set(req.key, p);
  return p;
}

/**
 * Sync lookup for rendering. Returns the exact result, else (editor only) a stale result for the same
 * slot, else null. On a miss a job is scheduled and onReady is called when a result lands.
 */
export function getAdjusted(
  layer: ImageLayer,
  src: SourceBitmap,
  onReady: (() => void) | undefined,
  allowStale: boolean,
): AdjustedImage | null {
  const req = makeRequest(layer, src);
  const hit = cache.get(req.key);
  if (hit) return hit;
  if (!failed.has(req.key)) {
    if (onReady) {
      let set = listeners.get(req.slot);
      if (!set) listeners.set(req.slot, (set = new Set()));
      set.add(onReady);
    }
    if (!inflight.has(req.key)) {
      if (slotBusy.has(req.slot)) slotNext.set(req.slot, req);
      else run(req, true);
    }
  }
  if (!allowStale) return null;
  const lastKey = lastBySlot.get(req.slot);
  return lastKey ? (cache.peek(lastKey) ?? null) : null;
}

/** Compute (or reuse) the exact adjusted image and pin it. Returns the key to unpin, or null on failure. */
export async function ensureAdjustedPinned(layer: ImageLayer, src: SourceBitmap): Promise<string | null> {
  const req = makeRequest(layer, src);
  if (!cache.has(req.key)) {
    failed.delete(req.key);
    const ok = await (inflight.get(req.key) ?? run(req, false));
    if (!ok) return null;
  }
  return cache.pin(req.key) ? req.key : null;
}

/** Unpin; full resolution results are dropped as soon as nobody needs them (they are large). */
export function unpinAdjusted(key: string): void {
  const left = cache.unpin(key);
  if (left === 0 && key.includes('|full|')) cache.delete(key);
}

export function clearAdjustedCache(): void {
  cache.clear();
  lastBySlot.clear();
  slotNext.clear();
  failed.clear();
  listeners.clear();
}
