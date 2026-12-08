import { t } from '@/i18n';
import { newId } from './ids';
import { DEFAULT_FONT_ID } from './fonts';
import { DEFAULT_FORMAT_ID, getFormat } from './formats';
import {
  NO_ADJUSTMENTS,
  type Artboard,
  type AssetMeta,
  type EffectLayer,
  type GroupLayer,
  type Id,
  type ImageLayer,
  type Layer,
  type LayerBase,
  type MaskLayer,
  type PostDocument,
  type Rect,
  type Shadow,
  type ShapeLayer,
  type StickerLayer,
  type Stroke,
  type TextLayer,
  type Transform,
} from './types';

export const DEFAULT_HANDLE = '@adevblogi';

export const NO_SHADOW: Shadow = {
  enabled: false,
  color: 'rgba(0,0,0,0.35)',
  blur: 24,
  offsetX: 0,
  offsetY: 8,
};
export const NO_STROKE: Stroke = { enabled: false, color: '#000000', width: 2 };

/* ---------- Documents and artboards ---------- */

export function createArtboard(
  formatId = DEFAULT_FORMAT_ID,
  name = t('names.artboard', { n: 1 }),
  size?: { width: number; height: number },
): Artboard {
  const f = getFormat(formatId);
  return {
    id: newId('ab'),
    name,
    formatId: f ? formatId : 'custom',
    width: size?.width ?? f?.width ?? 1080,
    height: size?.height ?? f?.height ?? 1080,
    background: { type: 'solid', color: '#ffffff' },
    children: [],
  };
}

export function createDocument(
  opts: { name?: string; formatId?: string; handle?: string } = {},
): PostDocument {
  const now = Date.now();
  return {
    id: newId('doc'),
    version: 1,
    name: opts.name ?? t('app.untitled'),
    createdAt: now,
    updatedAt: now,
    settings: { handle: opts.handle ?? DEFAULT_HANDLE },
    artboards: [createArtboard(opts.formatId ?? DEFAULT_FORMAT_ID, t('names.artboard', { n: 1 }))],
    layers: {},
    assets: {},
  };
}

/* ---------- Layer factories ---------- */

export function transform(rect: Rect, rotation = 0): Transform {
  return { ...rect, rotation, flipX: false, flipY: false };
}

function base<T extends Layer['type']>(
  type: T,
  artboardId: Id,
  rect: Rect,
  name: string,
): LayerBase & { type: T } {
  return {
    id: newId('l'),
    type,
    name,
    artboardId,
    parentId: null,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    transform: transform(rect),
  };
}

export function createImageLayer(
  artboardId: Id,
  assetId: Id,
  rect: Rect,
  name = t('names.image'),
): ImageLayer {
  return {
    ...base('image', artboardId, rect, name),
    assetId,
    crop: { x: 0, y: 0, width: 1, height: 1 },
    adjustments: { ...NO_ADJUSTMENTS },
    cornerRadius: 0,
    shadow: { ...NO_SHADOW },
    stroke: { ...NO_STROKE },
  };
}

export function createShapeLayer(
  artboardId: Id,
  kind: ShapeLayer['kind'],
  rect: Rect,
  patch: Partial<ShapeLayer> = {},
): ShapeLayer {
  const isLine = kind === 'line' || kind === 'arrow' || kind === 'path' || kind === 'highlighter';
  return {
    ...base('shape', artboardId, rect, t(`names.shape.${kind}`)),
    kind,
    fill: isLine ? { type: 'none' } : { type: 'none' },
    stroke: { enabled: true, color: '#ef4444', width: kind === 'highlighter' ? 28 : 6 },
    cornerRadius: 0,
    points: [],
    arrowStart: 'none',
    arrowEnd: kind === 'arrow' ? 'triangle' : 'none',
    badgeNumber: 1,
    badgeTextColor: '#ffffff',
    shadow: { ...NO_SHADOW },
    ...patch,
  };
}

export function createTextLayer(
  artboardId: Id,
  rect: Rect,
  text: string,
  patch: Partial<TextLayer> = {},
): TextLayer {
  return {
    ...base('text', artboardId, rect, text.slice(0, 24) || t('names.text')),
    text,
    fontFamily: DEFAULT_FONT_ID,
    fontSize: 64,
    fontWeight: 700,
    italic: false,
    color: '#111111',
    align: 'left',
    verticalAlign: 'top',
    lineHeight: 1.2,
    letterSpacing: 0,
    uppercase: false,
    outline: { ...NO_STROKE, color: '#ffffff', width: 4 },
    pill: { enabled: false, color: '#111111', paddingX: 24, paddingY: 12, radius: 16 },
    shadow: { ...NO_SHADOW },
    autoFit: false,
    ...patch,
  };
}

export function createStickerLayer(artboardId: Id, iconId: string, rect: Rect): StickerLayer {
  return {
    ...base('sticker', artboardId, rect, iconId),
    iconId,
    color: '#111111',
    strokeWidth: 2,
    fill: { type: 'none' },
  };
}

export function createGroupLayer(
  artboardId: Id,
  children: Id[],
  rect: Rect,
  name = t('names.group'),
): GroupLayer {
  return { ...base('group', artboardId, rect, name), children };
}

export function createEffectLayer(artboardId: Id, kind: EffectLayer['kind'], rect: Rect): EffectLayer {
  return {
    ...base('effect', artboardId, rect, t(`names.effect.${kind}`)),
    kind,
    amount: kind === 'blur' ? 16 : 14,
    color: '#111111',
    shape: 'rect',
    cornerRadius: 0,
  };
}

export function createMaskLayer(artboardId: Id, shape: MaskLayer['shape'], rect: Rect): MaskLayer {
  return {
    ...base('mask', artboardId, rect, t('names.mask')),
    shape,
    cornerRadius: 0,
    points: [],
    invert: false,
  };
}

/* ---------- Tree helpers (pure, work on drafts too) ---------- */

export function getArtboard(doc: PostDocument, id: Id | null | undefined): Artboard | undefined {
  return id ? doc.artboards.find((a) => a.id === id) : undefined;
}

/** The ordered child list that contains a layer (artboard.children or group.children). */
export function siblingsOf(doc: PostDocument, layer: Layer): Id[] {
  if (layer.parentId) {
    const parent = doc.layers[layer.parentId];
    if (parent && parent.type === 'group') return parent.children;
  }
  return getArtboard(doc, layer.artboardId)?.children ?? [];
}

/** Depth-first list of layer ids in an artboard, bottom -> top, including group members after their group. */
export function flattenArtboard(doc: PostDocument, artboardId: Id): Id[] {
  const out: Id[] = [];
  const walk = (ids: Id[]) => {
    for (const id of ids) {
      const l = doc.layers[id];
      if (!l) continue;
      out.push(id);
      if (l.type === 'group') walk(l.children);
    }
  };
  walk(getArtboard(doc, artboardId)?.children ?? []);
  return out;
}

/** All descendant ids of a layer (not including itself). */
export function descendantsOf(doc: PostDocument, id: Id): Id[] {
  const l = doc.layers[id];
  if (!l || l.type !== 'group') return [];
  const out: Id[] = [];
  for (const c of l.children) {
    out.push(c, ...descendantsOf(doc, c));
  }
  return out;
}

/** Axis aligned bounds of a transform, accounting for rotation. */
export function boundsOf(t: Transform): Rect {
  if (!t.rotation) return { x: t.x, y: t.y, width: t.width, height: t.height };
  const cx = t.x + t.width / 2;
  const cy = t.y + t.height / 2;
  const r = (t.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(r));
  const sin = Math.abs(Math.sin(r));
  const w = t.width * cos + t.height * sin;
  const h = t.width * sin + t.height * cos;
  return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

export function unionRects(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const r of rects) {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.width);
    y2 = Math.max(y2, r.y + r.height);
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Bounds of a layer; for groups, the union of children. */
export function layerBounds(doc: PostDocument, id: Id): Rect | null {
  const l = doc.layers[id];
  if (!l) return null;
  if (l.type === 'group') {
    return unionRects(l.children.map((c) => layerBounds(doc, c)).filter((r): r is Rect => !!r));
  }
  return boundsOf(l.transform);
}

/** Fit a source size into a box (contain), centered. */
export function fitContain(srcW: number, srcH: number, box: Rect): Rect {
  const s = Math.min(box.width / srcW, box.height / srcH);
  const w = srcW * s;
  const h = srcH * s;
  return { x: box.x + (box.width - w) / 2, y: box.y + (box.height - h) / 2, width: w, height: h };
}

/** Normalized crop rect that makes a source of srcW x srcH fill a box of boxW x boxH (cover), centered on focus. */
export function coverCrop(
  srcW: number,
  srcH: number,
  boxW: number,
  boxH: number,
  focus = { x: 0.5, y: 0.5 },
): Rect {
  const srcRatio = srcW / srcH;
  const boxRatio = boxW / boxH;
  if (srcRatio > boxRatio) {
    const w = boxRatio / srcRatio;
    const x = Math.min(1 - w, Math.max(0, focus.x - w / 2));
    return { x, y: 0, width: w, height: 1 };
  }
  const h = srcRatio / boxRatio;
  const y = Math.min(1 - h, Math.max(0, focus.y - h / 2));
  return { x: 0, y, width: 1, height: h };
}

/** Image assets only (documents may also hold audio tracks for animation). */
export function imageAssets(doc: PostDocument): AssetMeta[] {
  return Object.values(doc.assets).filter((a) => a.mime.startsWith('image/') && a.width > 0 && a.height > 0);
}
