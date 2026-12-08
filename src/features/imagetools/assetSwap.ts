/**
 * Reversible asset swaps for image layers (background removal, upscale): the processed result becomes a
 * new asset, the layer points to it and remembers the first original in `originalAssetId`.
 */
import type { Draft } from 'immer';
import { hasAsset, ingestFile, loadFull, releaseFull } from '@/core/assets';
import { editor } from '@/core/store';
import type { Id, ImageLayer, PostDocument } from '@/core/types';
import { t } from '@/i18n';

/** A private full-resolution copy of an asset, safe to transfer to a worker. */
export async function bitmapForProcessing(assetId: Id): Promise<ImageBitmap> {
  const full = await loadFull(assetId);
  try {
    return await createImageBitmap(full);
  } finally {
    releaseFull(assetId);
  }
}

/** Point a layer (and linked layers showing the same asset) to another asset. `original` null = clear. */
export function swapAssetDraft(d: Draft<PostDocument>, layerId: Id, assetId: Id, original: Id | null): void {
  const l = d.layers[layerId];
  if (!l || l.type !== 'image') return;
  const from = l.assetId;
  const targets = [l as Draft<ImageLayer>];
  if (l.linkId) {
    for (const o of Object.values(d.layers)) {
      if (o.id !== l.id && o.type === 'image' && o.linkId === l.linkId && o.assetId === from) targets.push(o);
    }
  }
  for (const x of targets) {
    x.assetId = assetId;
    if (original) x.originalAssetId = original;
    else delete x.originalAssetId;
  }
}

/**
 * Store a processed image as a new asset and swap it into the layer as one undo step.
 * Returns false when the layer changed meanwhile (deleted or a different image).
 */
export async function commitProcessedAsset(
  layerId: Id,
  srcAssetId: Id,
  blob: Blob,
  name: string,
  label: string,
): Promise<boolean> {
  const meta = await ingestFile(blob, name);
  const st = editor();
  const l = st.doc.layers[layerId];
  if (!l || l.type !== 'image' || l.assetId !== srcAssetId) return false;
  const original = l.originalAssetId ?? srcAssetId;
  return st.apply(label, (d) => {
    d.assets[meta.id] = meta;
    swapAssetDraft(d, layerId, meta.id, original);
  });
}

export function canRestore(layer: ImageLayer): boolean {
  return !!layer.originalAssetId && layer.originalAssetId !== layer.assetId;
}

/** Swap the original asset back (one undo step). */
export function restoreOriginal(layerId: Id): boolean {
  const st = editor();
  const l = st.doc.layers[layerId];
  if (!l || l.type !== 'image' || !canRestore(l)) return false;
  const orig = l.originalAssetId!;
  if (!st.doc.assets[orig] || !hasAsset(orig)) {
    st.toast(t('imagetools.restore.missing'), 'error');
    return false;
  }
  return st.apply(t('imagetools.restore.command'), (d) => swapAssetDraft(d, layerId, orig, null));
}

/** "photo.jpg" + "cutout", "png" -> "photo-cutout.png". */
export function derivedName(base: string | undefined, suffix: string, ext: string): string {
  return `${(base || 'image').replace(/\.[^.]+$/, '')}-${suffix}.${ext}`;
}
