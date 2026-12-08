/**
 * Crop session state and actions (begin / apply / cancel / aspect).
 */
import { create } from 'zustand';
import { getAssetBlob } from '@/core/assets';
import { CROP_ASPECTS } from '@/core/formats';
import { updateLayer } from '@/core/ops';
import { useEditor } from '@/core/store';
import type { Id, ImageLayer, Transform } from '@/core/types';
import { t } from '@/i18n';
import { setCanvasUi } from '@/editor/canvasStore';
import { cropResult, fitRatio, initCrop, type CropRects } from './cropMath';

export interface CropSession {
  layerId: Id;
  assetId: Id;
  start: Transform;
  rects: CropRects;
  initial: CropRects;
  aspectId: string;
}

export const useCrop = create<{ session: CropSession | null }>()(() => ({ session: null }));

export const cropSession = () => useCrop.getState().session;

export function setRects(rects: CropRects): void {
  const s = cropSession();
  if (s) useCrop.setState({ session: { ...s, rects } });
}

const urls = new Map<Id, string>();

/** Object URL of the original image (for the ghosted full-image preview). */
export function assetUrl(assetId: Id): string | null {
  const cached = urls.get(assetId);
  if (cached) return cached;
  const blob = getAssetBlob(assetId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urls.set(assetId, url);
  return url;
}

function releaseUrls() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
}

export function beginCrop(layerId: Id): boolean {
  const s = useEditor.getState();
  const l = s.doc.layers[layerId];
  if (!l || l.type !== 'image' || l.locked) return false;
  const rects = initCrop(l);
  useCrop.setState({
    session: {
      layerId,
      assetId: l.assetId,
      start: { ...l.transform },
      rects,
      initial: rects,
      aspectId: 'free',
    },
  });
  setCanvasUi({ hidden: [layerId] });
  s.select([layerId]);
  s.setUi({ editingLayerId: layerId });
  return true;
}

function end(): CropSession | null {
  const sess = cropSession();
  useCrop.setState({ session: null });
  setCanvasUi({ hidden: [] });
  const s = useEditor.getState();
  if (sess && s.ui.editingLayerId === sess.layerId) s.setUi({ editingLayerId: null });
  releaseUrls();
  return sess;
}

/** Write the crop into the document and leave crop mode. */
export function applyCrop(switchToSelect = true): void {
  const sess = end();
  const s = useEditor.getState();
  if (sess) {
    const cur = s.doc.layers[sess.layerId] as ImageLayer | undefined;
    const same = JSON.stringify(sess.rects) === JSON.stringify(sess.initial);
    if (cur && cur.type === 'image' && !same) {
      const r = cropResult(sess.start, sess.rects);
      s.apply(t('editor.history.crop'), (d) => updateLayer<ImageLayer>(d, sess.layerId, r));
    }
  }
  if (switchToSelect && s.activeToolId === 'crop') s.setTool('select');
}

export function cancelCrop(switchToSelect = true): void {
  end();
  const s = useEditor.getState();
  if (switchToSelect && s.activeToolId === 'crop') s.setTool('select');
}

/** Ratio of an aspect preset in layer px ('original' = the full image as placed). */
export function aspectRatio(aspectId: string, sess: CropSession): number | null {
  if (aspectId === 'original') return sess.rects.image.width / sess.rects.image.height;
  return CROP_ASPECTS.find((a) => a.id === aspectId)?.ratio ?? null;
}

export function setAspect(aspectId: string): void {
  const sess = cropSession();
  if (!sess) return;
  const ratio = aspectRatio(aspectId, sess);
  const frame = ratio ? fitRatio(sess.rects.frame, sess.rects.image, ratio) : sess.rects.frame;
  useCrop.setState({ session: { ...sess, aspectId, rects: { ...sess.rects, frame } } });
  useEditor.getState().setToolOptions('crop', { aspect: aspectId });
}

export function resetCrop(): void {
  const sess = cropSession();
  if (!sess) return;
  useCrop.setState({
    session: {
      ...sess,
      aspectId: 'free',
      rects: { image: sess.rects.image, frame: { ...sess.rects.image } },
    },
  });
}
