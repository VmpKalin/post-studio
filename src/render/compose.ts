/**
 * Compositing loop. Per container (artboard or group): children bottom to top.
 * - group with opacity < 1 or a blend mode renders into an offscreen sub-target, composited once;
 * - mask clips all following siblings: they render into a sub-target that is then cut with
 *   destination-in (or destination-out when inverted) and composited back;
 * - effect layers read the current target's pixels.
 * Sub-targets are bounded to the region that can change, so exports at high scale stay cheap.
 */
import { getArtboard } from '@/core/doc';
import type { GroupLayer, Id, Layer, MaskLayer, PostDocument, Rect, TextLayer } from '@/core/types';
import { drawEffectLayer } from './effects';
import {
  boxAabb,
  ellipsePath,
  layerMatrix,
  matScale,
  pixelRect,
  roundedRectPath,
  tracePoints,
  translateMat,
} from './geometry';
import { drawImageLayer } from './image';
import { blendOp, paintFill } from './paint';
import { drawShapeLayer } from './shapes';
import { drawSticker } from './stickers';
import { acquireSurface, releaseSurface } from './surfaces';
import { layoutText, drawTextLayer } from './text';
import type { Ctx2D, Mat, RenderContext, RenderOptions, Target } from './types';

function isDrawn(l: Layer, rc: RenderContext): boolean {
  return l.visible && !rc.opts.hidden?.has(l.id);
}

/* ---------- Visual bounds (for sizing sub-targets) ---------- */

function shadowPad(s: { enabled: boolean; blur: number; offsetX: number; offsetY: number }): number {
  return s.enabled ? s.blur * 1.5 + Math.max(Math.abs(s.offsetX), Math.abs(s.offsetY)) : 0;
}

function textOverflow(l: TextLayer): number {
  const lay = layoutText(l);
  const over = Math.max(0, lay.height - l.transform.height, lay.width - l.transform.width);
  return over + lay.fontSize * 0.5;
}

/** Extra margin (artboard px) a layer may paint outside its box. */
function layerPad(l: Layer): number {
  switch (l.type) {
    case 'image':
      return shadowPad(l.shadow);
    case 'shape': {
      const sw = l.stroke.enabled ? l.stroke.width : 0;
      return sw * 4 + 12 + shadowPad(l.shadow);
    }
    case 'text': {
      const pill = l.pill.enabled ? Math.max(l.pill.paddingX, l.pill.paddingY) : 0;
      const outline = l.outline.enabled ? l.outline.width : 0;
      return textOverflow(l) + pill + outline + shadowPad(l.shadow);
    }
    case 'sticker':
      return (l.strokeWidth * Math.max(l.transform.width, l.transform.height)) / 24 + 2;
    default:
      return 0;
  }
}

/** Device-space bounds of what a layer can paint into target t (null when it paints nothing). */
function deviceBounds(doc: PostDocument, l: Layer, t: Target, rc: RenderContext): Rect | null {
  if (!isDrawn(l, rc)) return null;
  if (l.type === 'mask') return null;
  if (l.type === 'group') return unionBounds(doc, l.children, t, rc);
  const m = layerMatrix(t.base, l.transform);
  return boxAabb(m, l.transform.width, l.transform.height, layerPad(l) * rc.ds + 2);
}

function unionBounds(doc: PostDocument, ids: Id[], t: Target, rc: RenderContext): Rect | null {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const id of ids) {
    const l = doc.layers[id];
    if (!l) continue;
    const b = deviceBounds(doc, l, t, rc);
    if (!b) continue;
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.width);
    y2 = Math.max(y2, b.y + b.height);
  }
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

/* ---------- Sub-targets ---------- */

function withSubTarget(
  t: Target,
  region: Rect,
  draw: (sub: Target) => void,
  composite: (ctx: Ctx2D) => void,
  finish?: (sub: Target) => void,
): void {
  const s = acquireSurface(region.width, region.height);
  try {
    const sub: Target = {
      ctx: s.ctx,
      base: translateMat(t.base, -region.x, -region.y),
      width: region.width,
      height: region.height,
    };
    draw(sub);
    finish?.(sub);
    const ctx = t.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    composite(ctx);
    ctx.drawImage(
      s.canvas,
      0,
      0,
      region.width,
      region.height,
      region.x,
      region.y,
      region.width,
      region.height,
    );
    ctx.restore();
  } finally {
    releaseSurface(s);
  }
}

function traceMask(ctx: Ctx2D, l: MaskLayer): void {
  const { width: w, height: h } = l.transform;
  if (l.shape === 'ellipse') ellipsePath(ctx, w, h);
  else if (l.shape === 'path' && l.points.length >= 3) {
    tracePoints(
      ctx,
      l.points.map((p) => ({ x: p.x * w, y: p.y * h })),
      true,
      true,
    );
  } else roundedRectPath(ctx, 0, 0, w, h, l.cornerRadius);
}

function renderMasked(t: Target, mask: MaskLayer, ids: Id[], from: number, rc: RenderContext): void {
  const m = layerMatrix(t.base, mask.transform);
  const full = { x: 0, y: 0, width: t.width, height: t.height };
  const content = unionBounds(rc.doc, ids.slice(from), t, rc);
  if (!content) return;
  // Non-inverted masks show nothing outside the mask box, so the sub-target can be that small.
  const area = mask.invert
    ? content
    : intersect(content, boxAabb(m, mask.transform.width, mask.transform.height, 2));
  const region = area && pixelRect(area, full.width, full.height);
  if (!region) return;
  withSubTarget(
    t,
    region,
    (sub) => renderList(sub, ids, from, rc),
    () => {},
    (sub) => {
      // Rasterize the mask into its own surface and cut with drawImage, which composites over the
      // whole region on every browser (shape fills with destination-in are not uniform everywhere).
      const ms = acquireSurface(sub.width, sub.height);
      try {
        const mm = layerMatrix(sub.base, mask.transform);
        ms.ctx.setTransform(mm[0], mm[1], mm[2], mm[3], mm[4], mm[5]);
        ms.ctx.fillStyle = '#fff';
        ms.ctx.beginPath();
        traceMask(ms.ctx, mask);
        ms.ctx.fill();
        const c = sub.ctx;
        c.save();
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = 1;
        c.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
        c.drawImage(ms.canvas, 0, 0, sub.width, sub.height, 0, 0, sub.width, sub.height);
        c.restore();
      } finally {
        releaseSurface(ms);
      }
    },
  );
}

function intersect(a: Rect, b: Rect): Rect | null {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  return x2 > x1 && y2 > y1 ? { x: x1, y: y1, width: x2 - x1, height: y2 - y1 } : null;
}

function renderGroup(t: Target, g: GroupLayer, rc: RenderContext): void {
  if (g.opacity <= 0) return;
  if (g.opacity >= 1 && g.blendMode === 'normal') {
    renderList(t, g.children, 0, rc);
    return;
  }
  const b = unionBounds(rc.doc, g.children, t, rc);
  const region = b && pixelRect(b, t.width, t.height);
  if (!region) return;
  withSubTarget(
    t,
    region,
    (sub) => renderList(sub, g.children, 0, rc),
    (ctx) => {
      ctx.globalAlpha *= g.opacity;
      ctx.globalCompositeOperation = blendOp(g.blendMode);
    },
  );
}

/* ---------- Leaf layers ---------- */

function drawLeaf(t: Target, l: Layer, rc: RenderContext): void {
  if (l.opacity <= 0) return;
  const ctx = t.ctx;
  const m: Mat = layerMatrix(t.base, l.transform);
  ctx.save();
  ctx.globalAlpha *= Math.min(1, l.opacity);
  ctx.globalCompositeOperation = blendOp(l.blendMode);
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  try {
    switch (l.type) {
      case 'image':
        drawImageLayer(ctx, l, rc);
        break;
      case 'shape':
        drawShapeLayer(ctx, l, rc);
        break;
      case 'text':
        drawTextLayer(ctx, l, rc);
        break;
      case 'sticker':
        drawSticker(ctx, l.iconId, l.transform.width, l.transform.height, {
          color: l.color,
          strokeWidth: l.strokeWidth,
          fill: l.fill,
        });
        break;
      case 'effect':
        drawEffectLayer(t, l, m, rc);
        break;
      default:
        break;
    }
  } finally {
    ctx.restore();
  }
}

/** Render ids[from..] into target t. */
function renderList(t: Target, ids: Id[], from: number, rc: RenderContext): void {
  for (let i = from; i < ids.length; i++) {
    const l = rc.doc.layers[ids[i]!];
    if (!l || !isDrawn(l, rc)) continue;
    if (l.type === 'mask') {
      renderMasked(t, l, ids, i + 1, rc);
      return;
    }
    if (l.type === 'group') renderGroup(t, l, rc);
    else drawLeaf(t, l, rc);
  }
}

/**
 * Render an artboard into ctx at opts.scale on top of the context's current transform.
 * Synchronous and pure over the scene graph; uses only caches filled by prepareArtboard or by
 * earlier renders (missing async data is requested and reported through opts.onAsyncReady).
 */
export function renderArtboard(ctx: Ctx2D, doc: PostDocument, artboardId: Id, opts: RenderOptions): void {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return;
  ctx.save();
  try {
    ctx.scale(opts.scale, opts.scale);
    const dm = ctx.getTransform();
    const base: Mat = [dm.a, dm.b, dm.c, dm.d, dm.e, dm.f];
    const rc: RenderContext = { doc, opts, ds: matScale(base) || 1 };
    const target: Target = { ctx, base, width: ctx.canvas.width, height: ctx.canvas.height };
    if (opts.background !== false && ab.background.type !== 'none') {
      ctx.save();
      paintFill(ctx, ab.background, ab.width, ab.height, rc, () => ctx.rect(0, 0, ab.width, ab.height));
      ctx.restore();
    }
    renderList(target, ab.children, 0, rc);
  } finally {
    ctx.restore();
  }
}
