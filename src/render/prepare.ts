/**
 * Async preparation before a render that must be exact (export, thumbnails): decode bitmaps, load
 * fonts, compute adjusted images and blurred fills, and pin them until the returned release runs.
 */
import { ensureProxy, loadFull, releaseFull } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import type { Fill, Id, Layer, PostDocument } from '@/core/types';
import { isIdentityAdjustments } from '@/imaging/adjust';
import { ensureAdjustedPinned, unpinAdjusted } from './adjusted';
import { pinBlurredCover } from './paint';
import { sourceBitmap } from './source';
import { loadFontForRender } from './text';
import type { RenderQuality } from './types';

export interface PrepareOptions {
  /** Output scale of the coming render; lets blurred image fills be precomputed at the right size. */
  scale?: number;
}

/** Visible layers of an artboard (invisible groups hide their subtree). */
function visibleLayers(doc: PostDocument, ids: Id[], out: Layer[] = []): Layer[] {
  for (const id of ids) {
    const l = doc.layers[id];
    if (!l || !l.visible) continue;
    out.push(l);
    if (l.type === 'group') visibleLayers(doc, l.children, out);
  }
  return out;
}

export async function prepareArtboard(
  doc: PostDocument,
  artboardId: Id,
  quality: RenderQuality,
  opts: PrepareOptions = {},
): Promise<() => void> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return () => {};
  const layers = visibleLayers(doc, ab.children);
  const assetIds = new Set<Id>();
  const fillAsset = (f: Fill) => {
    if (f.type === 'image-blur') assetIds.add(f.assetId);
  };
  fillAsset(ab.background);
  const fonts = new Map<string, [string, number, boolean]>();
  for (const l of layers) {
    if (l.type === 'image') assetIds.add(l.assetId);
    else if (l.type === 'shape') {
      fillAsset(l.fill);
      if (l.kind === 'badge') fonts.set('manrope|700|0', ['manrope', 700, false]);
    } else if (l.type === 'sticker') fillAsset(l.fill);
    else if (l.type === 'text')
      fonts.set(`${l.fontFamily}|${l.fontWeight}|${l.italic ? 1 : 0}`, [
        l.fontFamily,
        l.fontWeight,
        l.italic,
      ]);
  }

  const loadedFull: Id[] = [];
  const pins: string[] = [];
  const unpinFns: (() => void)[] = [];
  const release = () => {
    pins.forEach(unpinAdjusted);
    unpinFns.forEach((f) => f());
    loadedFull.forEach(releaseFull);
    pins.length = 0;
    unpinFns.length = 0;
    loadedFull.length = 0;
  };

  try {
    // Bitmaps and fonts in parallel. A missing asset should not fail the whole export.
    await Promise.all([
      ...[...assetIds].map(async (id) => {
        try {
          if (quality === 'full') {
            await loadFull(id);
            loadedFull.push(id);
          } else await ensureProxy(id);
        } catch {
          /* unknown or undecodable asset: rendered as missing */
        }
      }),
      ...[...fonts.values()].map(([f, w, i]) => loadFontForRender(f, w, i)),
    ]);

    // Adjusted images (worker), awaited and pinned so the render uses exact results.
    await Promise.all(
      layers.map(async (l) => {
        if (l.type !== 'image' || isIdentityAdjustments(l.adjustments)) return;
        const src = sourceBitmap(l.assetId, quality);
        if (!src) return;
        const key = await ensureAdjustedPinned(l, src);
        if (key) pins.push(key);
      }),
    );

    if (opts.scale && ab.background.type === 'image-blur') {
      const bg = ab.background;
      unpinFns.push(pinBlurredCover(bg.assetId, quality, bg.blur, ab.width, ab.height, opts.scale));
    }
  } catch (err) {
    release();
    throw err;
  }
  return release;
}
