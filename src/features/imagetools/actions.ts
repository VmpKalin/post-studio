/**
 * Entry points for shortcuts, menu items and panels (loaded on demand). Each action works on the single
 * selected image layer and is one undo step.
 */
import { activeArtboard, editor, singleSelected } from '@/core/store';
import { updateLayer } from '@/core/ops';
import type { Id, ImageLayer } from '@/core/types';
import { t } from '@/i18n';
import { autoEnhance } from '@/smart/color';
import { upscaleBitmap, UPSCALE_MAX_PIXELS } from '@/smart/ml/upscaleClient';
import { removeImageBackground } from '@/features/bgremove/api';
import { bitmapForProcessing, commitProcessedAsset, derivedName, restoreOriginal } from './assetSwap';
import { checkArtboardContrast } from './contrastCheck';
import { paletteFor, paletteSource } from './palette';
import { assetPixels } from './pixels';
import { isBusy, setJob } from './state';
import { suggestTitle } from './title';

export function selectedImage(): ImageLayer | null {
  const l = singleSelected();
  return l?.type === 'image' ? l : null;
}

function needImage(): ImageLayer | null {
  const l = selectedImage();
  if (!l) editor().toast(t('imagetools.selectImage'), 'info');
  return l;
}

/** Exposure, white balance and contrast from the image histogram into the layer adjustments. */
export async function autoEnhanceLayer(layerId: Id): Promise<boolean> {
  const l = editor().doc.layers[layerId];
  if (l?.type !== 'image') return false;
  try {
    const px = await assetPixels(l.assetId, l.crop, 256);
    const adjustments = autoEnhance(px);
    const ok = editor().apply(t('imagetools.enhance.command'), (d) => {
      if (d.layers[layerId]?.type === 'image') updateLayer(d, layerId, { adjustments });
    });
    if (ok) editor().toast(t('imagetools.enhance.done'), 'success');
    return ok;
  } catch (err) {
    console.warn('[enhance]', err);
    editor().toast(t('imagetools.enhance.failed'), 'error');
    return false;
  }
}

/** 2x "improved scaling" (Lanczos + anti-ringing + sharpening) into a new asset, reversible. */
export async function upscaleLayer(layerId: Id): Promise<boolean> {
  const st = editor();
  const l = st.doc.layers[layerId];
  if (l?.type !== 'image') return false;
  const meta = st.doc.assets[l.assetId];
  if (!meta) return false;
  if (isBusy(layerId)) {
    st.toast(t('imagetools.busy'), 'info');
    return false;
  }
  if (meta.width * meta.height * 1.44 > UPSCALE_MAX_PIXELS) {
    st.toast(t('imagetools.upscale.tooLarge'), 'info');
    return false;
  }
  const keepsAlpha = meta.mime === 'image/png' || meta.mime === 'image/webp' || meta.mime === 'image/gif';
  const type = keepsAlpha ? 'image/png' : 'image/jpeg';
  setJob(layerId, { kind: 'upscale', phase: 'prepare', progress: null });
  try {
    const bitmap = await bitmapForProcessing(l.assetId);
    setJob(layerId, { kind: 'upscale', phase: 'process', progress: 0 });
    const res = await upscaleBitmap(bitmap, {
      factor: 2,
      type,
      onProgress: (p) => setJob(layerId, { kind: 'upscale', phase: 'process', progress: p }),
    });
    setJob(layerId, { kind: 'upscale', phase: 'save', progress: null });
    const ok = await commitProcessedAsset(
      layerId,
      l.assetId,
      res.blob,
      derivedName(meta.name, '2x', type === 'image/png' ? 'png' : 'jpg'),
      t('imagetools.upscale.command'),
    );
    if (ok) editor().toast(t('imagetools.upscale.done', { width: res.width, height: res.height }), 'success');
    return ok;
  } catch (err) {
    console.warn('[upscale]', err);
    editor().toast(t('imagetools.upscale.failed'), 'error');
    return false;
  } finally {
    setJob(layerId, null);
  }
}

/* ---------- Shortcut / menu entry points ---------- */

export async function runRemoveBackground(): Promise<void> {
  const l = needImage();
  if (l) await removeImageBackground(l.id);
}

export async function runAutoEnhance(): Promise<void> {
  const l = needImage();
  if (l) await autoEnhanceLayer(l.id);
}

export async function runUpscale(): Promise<void> {
  const l = needImage();
  if (l) await upscaleLayer(l.id);
}

export function runRestore(): void {
  const l = needImage();
  if (l) restoreOriginal(l.id);
}

export async function runSuggestTitle(): Promise<void> {
  const st = editor();
  const ab = activeArtboard(st);
  const img = selectedImage();
  try {
    const s = await suggestTitle(ab.id, img?.id ?? null);
    if (!s) st.toast(t('imagetools.title.none'), 'info');
    else st.toast(t('imagetools.title.found'), 'success');
  } catch (err) {
    console.warn('[title]', err);
    st.toast(t('imagetools.title.failed'), 'error');
  }
}

/** Menu: check the active artboard and summarize; deselect so the artboard panel shows the details. */
export async function runContrastCheck(): Promise<void> {
  const st = editor();
  const ab = activeArtboard(st);
  try {
    const src = paletteSource(st.doc, ab.id);
    const palette = src ? await paletteFor(src.assetId, src.crop).catch(() => []) : [];
    const rows = await checkArtboardContrast(st.doc, ab.id, palette);
    st.select([]);
    const failing = rows.filter((r) => !r.pass).length;
    if (!rows.length) st.toast(t('imagetools.contrast.noText'), 'info');
    else if (!failing) st.toast(t('imagetools.contrast.allGood'), 'success');
    else st.toast(t('imagetools.contrast.summary', { count: failing }), 'info');
  } catch (err) {
    console.warn('[contrast]', err);
    st.toast(t('imagetools.contrast.failed'), 'error');
  }
}
