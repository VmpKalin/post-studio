/**
 * Background removal for an image layer: MediaPipe selfie segmentation on-device, the cut-out PNG becomes
 * a new asset, the layer keeps the original in `originalAssetId` (one undo step, "Restore original").
 * Errors are reported with a toast; the contract only says whether the layer changed.
 */
import { editor } from '@/core/store';
import type { Id } from '@/core/types';
import { t } from '@/i18n';
import { bitmapForProcessing, commitProcessedAsset, derivedName } from '@/features/imagetools/assetSwap';
import { isBusy, setJob } from '@/features/imagetools/state';
import { ensureModelConsent } from '@/smart/ml/models';
import { cutoutBitmap, SEGMENT_MODEL, SegmentError } from '@/smart/ml/segment';

function errorText(err: unknown): string {
  if (err instanceof SegmentError) {
    switch (err.code) {
      case 'no-subject':
        return t('imagetools.bg.noSubject');
      case 'download':
        return t('imagetools.bg.downloadFailed');
      case 'init':
        return t('imagetools.bg.initFailed');
      default:
        return t('imagetools.bg.failed');
    }
  }
  return t('imagetools.bg.failed');
}

export async function removeBackgroundForLayer(layerId: Id): Promise<boolean> {
  const st = editor();
  const layer = st.doc.layers[layerId];
  if (!layer || layer.type !== 'image') return false;
  if (isBusy(layerId)) {
    st.toast(t('imagetools.busy'), 'info');
    return false;
  }
  const srcAssetId = layer.assetId;
  const meta = st.doc.assets[srcAssetId];
  setJob(layerId, { kind: 'bg', phase: 'prepare', progress: null });
  try {
    if (!(await ensureModelConsent(SEGMENT_MODEL))) return false;
    const bitmap = await bitmapForProcessing(srcAssetId);
    const { blob } = await cutoutBitmap(bitmap, (p) => setJob(layerId, { kind: 'bg', ...p }));
    setJob(layerId, { kind: 'bg', phase: 'save', progress: null });
    const ok = await commitProcessedAsset(
      layerId,
      srcAssetId,
      blob,
      derivedName(meta?.name, 'cutout', 'png'),
      t('imagetools.bg.command'),
    );
    if (ok) editor().toast(t('imagetools.bg.done'), 'success');
    return ok;
  } catch (err) {
    if (err instanceof SegmentError && err.code === 'declined') return false;
    console.warn('[bgremove]', err);
    editor().toast(errorText(err), 'error');
    return false;
  } finally {
    setJob(layerId, null);
  }
}
