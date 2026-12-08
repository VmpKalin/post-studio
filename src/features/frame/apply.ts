import { t } from '@/i18n';
/** The frame command recipe. Pure over an Immer draft so it is one undoable step and testable. */
import type { Draft } from 'immer';
import { createTextLayer, getArtboard } from '@/core/doc';
import { addLayer, removeLayers } from '@/core/ops';
import type { Id, ImageLayer, Layer, PostDocument, TextLayer } from '@/core/types';
import {
  BODY_LINE_HEIGHT,
  FRAME_ROLES,
  TITLE_LINE_HEIGHT,
  computeFrameLayout,
  findMainImage,
  frameBackground,
  frameShadow,
  imageSourceSize,
  type FrameSettings,
} from './layout';

type D = Draft<PostDocument>;

function findRole(doc: PostDocument, artboardId: Id, role: string): TextLayer | null {
  for (const l of Object.values(doc.layers))
    if (l.artboardId === artboardId && l.role === role && l.type === 'text') return l;
  return null;
}

function upsertText(
  d: D,
  artboardId: Id,
  role: string,
  text: string,
  rect: { x: number; y: number; width: number; height: number } | null,
  patch: Partial<TextLayer>,
): Id | null {
  const doc = d as PostDocument;
  const existing = findRole(doc, artboardId, role);
  if (!text.trim() || !rect) {
    if (existing) removeLayers(d, [existing.id]);
    return null;
  }
  const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  if (existing) {
    // Direct assignment on purpose: frame text is per artboard, sizes must not propagate to linked copies.
    const l = d.layers[existing.id] as Draft<TextLayer>;
    Object.assign(l, patch, { text });
    Object.assign(l.transform, box, { rotation: 0 });
    return existing.id;
  }
  const layer = createTextLayer(artboardId, box, text, { ...patch, role });
  addLayer(d, layer);
  return layer.id;
}

export interface ApplyFrameResult {
  imageId: Id | null;
}

/** Apply the frame to an artboard. Re-applying updates the same layers (found by role). */
export function applyFrame(
  d: D,
  artboardId: Id,
  s: FrameSettings,
  opts: { handle: string; selection?: Id[] },
): ApplyFrameResult {
  const doc = d as PostDocument;
  const ab = getArtboard(doc, artboardId);
  if (!ab) return { imageId: null };
  const main = findMainImage(doc, artboardId, opts.selection ?? []);
  const handleText = opts.handle.trim();
  const layout = computeFrameLayout({
    width: ab.width,
    height: ab.height,
    settings: { ...s, showHandle: s.showHandle && !!handleText },
    image: main ? imageSourceSize(doc, main) : null,
  });
  const unit = layout.unit;

  const abDraft = d.artboards.find((a) => a.id === artboardId)!;
  abDraft.background = frameBackground(s, main?.assetId ?? null, unit) as Draft<typeof abDraft.background>;

  if (main) {
    // Only one frame image per artboard.
    for (const l of Object.values(d.layers))
      if (l.artboardId === artboardId && l.role === FRAME_ROLES.image && l.id !== main.id) delete l.role;
    const img = d.layers[main.id] as Draft<ImageLayer>;
    img.role = FRAME_ROLES.image;
    if (layout.image) {
      const old = { ...img.transform };
      Object.assign(img.transform, layout.image, { rotation: 0 });
      carryAnnotations(d, artboardId, main.id, old, img.transform);
    }
    img.cornerRadius = Math.round((Math.max(0, s.radius) / 100) * unit);
    img.shadow = frameShadow(s.shadowStrength, unit, s.shadow);
  }

  const common: Partial<TextLayer> = {
    fontFamily: s.fontFamily,
    color: s.textColor,
    verticalAlign: 'top',
    autoFit: true,
    uppercase: false,
    italic: false,
  };
  upsertText(d, artboardId, FRAME_ROLES.title, s.title, layout.title, {
    ...common,
    name: t('frame.layerNames.title'),
    fontSize: layout.title?.fontSize ?? 60,
    fontWeight: 800,
    align: s.align,
    lineHeight: TITLE_LINE_HEIGHT,
    letterSpacing: 0,
  });
  upsertText(d, artboardId, FRAME_ROLES.subtitle, s.subtitle, layout.subtitle, {
    ...common,
    name: t('frame.layerNames.subtitle'),
    fontSize: layout.subtitle?.fontSize ?? 36,
    fontWeight: 500,
    align: s.align,
    lineHeight: BODY_LINE_HEIGHT,
    letterSpacing: 0,
  });
  upsertText(d, artboardId, FRAME_ROLES.handle, s.showHandle ? handleText : '', layout.handle, {
    ...common,
    name: t('frame.layerNames.handle'),
    fontSize: layout.handle?.fontSize ?? 28,
    fontWeight: 600,
    align: layout.handle?.align ?? 'right',
    lineHeight: BODY_LINE_HEIGHT,
    letterSpacing: 0,
    autoFit: false,
  });
  return { imageId: main?.id ?? null };
}

/** Remove frame text layers and the frame role. Keeps the image and background. */
export function removeFrame(d: D, artboardId: Id): void {
  const ids: Id[] = [];
  for (const l of Object.values(d.layers) as Layer[]) {
    if (l.artboardId !== artboardId) continue;
    if (l.role === FRAME_ROLES.title || l.role === FRAME_ROLES.subtitle || l.role === FRAME_ROLES.handle)
      ids.push(l.id);
    else if (l.role === FRAME_ROLES.image) delete (d.layers[l.id] as Draft<Layer>).role;
  }
  removeLayers(d, ids);
}

/** True when the artboard already has a frame (so settings edits can re-apply live). */
export function hasFrame(doc: PostDocument, artboardId: Id): boolean {
  return Object.values(doc.layers).some(
    (l) => l.artboardId === artboardId && typeof l.role === 'string' && l.role.startsWith('frame-'),
  );
}

/**
 * Move annotations that sit on the main image (arrows, blur boxes, badges, stickers...) together with it,
 * so a redaction or an arrow keeps pointing at the same spot after the frame refits the photo.
 */
function carryAnnotations(
  d: D,
  artboardId: Id,
  imageId: Id,
  from: { x: number; y: number; width: number; height: number },
  to: { x: number; y: number; width: number; height: number },
): void {
  if (from.width <= 0 || from.height <= 0) return;
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  if (sx === 1 && sy === 1 && from.x === to.x && from.y === to.y) return;
  const k = Math.sqrt(sx * sy);
  const frameRoles = new Set<string>(Object.values(FRAME_ROLES));
  for (const l of Object.values(d.layers)) {
    if (l.artboardId !== artboardId || l.id === imageId || l.type === 'group') continue;
    if (l.role && frameRoles.has(l.role)) continue;
    const t = l.transform;
    const cx = t.x + t.width / 2;
    const cy = t.y + t.height / 2;
    if (cx < from.x || cx > from.x + from.width || cy < from.y || cy > from.y + from.height) continue;
    t.x = to.x + (t.x - from.x) * sx;
    t.y = to.y + (t.y - from.y) * sy;
    t.width *= sx;
    t.height *= sy;
    if (l.type === 'text') l.fontSize *= k;
    if (l.type === 'shape' || l.type === 'sticker') {
      if ('stroke' in l && l.stroke) l.stroke.width *= k;
      if (l.type === 'sticker') l.strokeWidth *= k;
    }
    if (l.type === 'effect' && l.kind !== 'redact') l.amount *= k;
  }
}
