/** Shape layers: rect, ellipse, line, arrow, path, highlighter, badge. Points are normalized to the box. */
import { canvasFont } from '@/core/fonts';
import type { ArrowHead, Point, ShapeLayer } from '@/core/types';
import { arrowHead, ellipsePath, roundedRectPath, tracePoints } from './geometry';
import { applyShadow, drawShadowOnly, paintFill } from './paint';
import { fontReady } from './text';
import type { Ctx2D, RenderContext } from './types';

function boxPoints(l: ShapeLayer): Point[] {
  const { width: w, height: h } = l.transform;
  if (l.points.length >= 2 || (l.points.length === 1 && l.kind !== 'line' && l.kind !== 'arrow')) {
    return l.points.map((p) => ({ x: p.x * w, y: p.y * h }));
  }
  // Lines without points run horizontally through the middle of the box.
  return [
    { x: 0, y: h / 2 },
    { x: w, y: h / 2 },
  ];
}

/** Fill (with shadow) then stroke a closed shape. */
function fillAndStroke(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext, trace: () => void): void {
  const { width: w, height: h } = l.transform;
  const hasFill = l.fill.type !== 'none';
  const hasStroke = l.stroke.enabled && l.stroke.width > 0;
  if (hasFill) {
    ctx.save();
    if (l.shadow.enabled) {
      // Image fills are drawn through a clip, which would cut the shadow off: cast it separately.
      if (l.fill.type === 'image-blur') drawShadowOnly(ctx, l.shadow, rc.ds, w, h, trace);
      else applyShadow(ctx, l.shadow, rc.ds);
    }
    paintFill(ctx, l.fill, w, h, rc, trace);
    ctx.restore();
  }
  if (hasStroke) {
    ctx.save();
    if (l.shadow.enabled && !hasFill) applyShadow(ctx, l.shadow, rc.ds);
    ctx.strokeStyle = l.stroke.color;
    ctx.lineWidth = l.stroke.width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    trace();
    ctx.stroke();
    ctx.restore();
  }
}

function drawHead(ctx: Ctx2D, kind: ArrowHead, tip: Point, from: Point, sw: number, maxLen: number): Point {
  if (kind === 'none') return tip;
  const g = arrowHead(tip, from, sw, maxLen);
  ctx.beginPath();
  ctx.moveTo(g.left.x, g.left.y);
  ctx.lineTo(g.tip.x, g.tip.y);
  ctx.lineTo(g.right.x, g.right.y);
  if (kind === 'triangle') {
    ctx.closePath();
    ctx.fill();
    // The shaft stops under the head so its round cap never pokes through the tip.
    return g.base;
  }
  ctx.stroke();
  return tip;
}

function drawLineShape(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext): void {
  if (!l.stroke.enabled || l.stroke.width <= 0) return;
  const pts = boxPoints(l);
  const n = pts.length;
  const sw = l.stroke.width;
  ctx.strokeStyle = l.stroke.color;
  ctx.fillStyle = l.stroke.color;
  ctx.lineWidth = sw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (l.shadow.enabled) applyShadow(ctx, l.shadow, rc.ds);
  const first = pts[0]!;
  const last = pts[n - 1]!;
  const segStart = Math.hypot(pts[1]!.x - first.x, pts[1]!.y - first.y);
  const segEnd = Math.hypot(last.x - pts[n - 2]!.x, last.y - pts[n - 2]!.y);
  const bothHeads = l.arrowStart !== 'none' && l.arrowEnd !== 'none' && n === 2;
  const maxStart = bothHeads ? segStart * 0.45 : segStart * 0.9;
  const maxEnd = bothHeads ? segEnd * 0.45 : segEnd * 0.9;
  const start = drawHead(ctx, l.arrowStart, first, pts[1]!, sw, maxStart);
  const end = drawHead(ctx, l.arrowEnd, last, pts[n - 2]!, sw, maxEnd);
  const shaft = pts.slice();
  shaft[0] = start;
  shaft[n - 1] = end;
  ctx.beginPath();
  tracePoints(ctx, shaft, false, false);
  ctx.stroke();
}

function drawFreePath(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext): void {
  const pts = boxPoints(l);
  const { width: w, height: h } = l.transform;
  const hasFill = l.fill.type !== 'none';
  if (hasFill) {
    ctx.save();
    if (l.shadow.enabled) applyShadow(ctx, l.shadow, rc.ds);
    paintFill(ctx, l.fill, w, h, rc, () => tracePoints(ctx, pts, true, true));
    ctx.restore();
  }
  if (l.stroke.enabled && l.stroke.width > 0) {
    ctx.save();
    if (l.shadow.enabled && !hasFill) applyShadow(ctx, l.shadow, rc.ds);
    ctx.strokeStyle = l.stroke.color;
    ctx.lineWidth = l.stroke.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    tracePoints(ctx, pts, true, false);
    ctx.stroke();
    ctx.restore();
  }
}

function drawHighlighter(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext): void {
  if (!l.stroke.enabled || l.stroke.width <= 0) return;
  // Marker look: multiply over what is below (unless the user picked another blend mode).
  if (l.blendMode === 'normal') ctx.globalCompositeOperation = 'multiply';
  if (l.shadow.enabled) applyShadow(ctx, l.shadow, rc.ds);
  ctx.strokeStyle = l.stroke.color;
  ctx.lineWidth = l.stroke.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  tracePoints(ctx, boxPoints(l), true, false);
  ctx.stroke();
}

function drawBadge(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext): void {
  const { width: w, height: h } = l.transform;
  const r = Math.min(Math.abs(w), Math.abs(h)) / 2;
  const circle = () => {
    ctx.moveTo(w / 2 + r, h / 2);
    ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
    ctx.closePath();
  };
  const hasFill = l.fill.type !== 'none';
  ctx.save();
  if (l.shadow.enabled) applyShadow(ctx, l.shadow, rc.ds);
  if (hasFill) paintFill(ctx, l.fill, w, h, rc, circle);
  else {
    ctx.fillStyle = l.stroke.color;
    ctx.beginPath();
    circle();
    ctx.fill();
  }
  ctx.restore();
  if (hasFill && l.stroke.enabled && l.stroke.width > 0) {
    ctx.strokeStyle = l.stroke.color;
    ctx.lineWidth = l.stroke.width;
    ctx.beginPath();
    circle();
    ctx.stroke();
  }
  fontReady('manrope', 700, false, rc.opts.onAsyncReady);
  const label = String(l.badgeNumber);
  let size = Math.abs(h) * 0.55;
  ctx.font = canvasFont('manrope', size, 700);
  // Keep multi-digit numbers inside the circle.
  const tw = ctx.measureText(label).width;
  const maxW = r * 1.5;
  if (tw > maxW && tw > 0) {
    size *= maxW / tw;
    ctx.font = canvasFont('manrope', size, 700);
  }
  ctx.fillStyle = l.badgeTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Digits sit slightly high with a middle baseline; nudge down a little.
  ctx.fillText(label, w / 2, h / 2 + size * 0.04);
}

/** Draw a shape layer in its local box (transform already applied). */
export function drawShapeLayer(ctx: Ctx2D, l: ShapeLayer, rc: RenderContext): void {
  const { width: w, height: h } = l.transform;
  switch (l.kind) {
    case 'rect':
      fillAndStroke(ctx, l, rc, () => roundedRectPath(ctx, 0, 0, w, h, l.cornerRadius));
      break;
    case 'ellipse':
      fillAndStroke(ctx, l, rc, () => ellipsePath(ctx, w, h));
      break;
    case 'line':
    case 'arrow':
      drawLineShape(ctx, l, rc);
      break;
    case 'path':
      drawFreePath(ctx, l, rc);
      break;
    case 'highlighter':
      drawHighlighter(ctx, l, rc);
      break;
    case 'badge':
      drawBadge(ctx, l, rc);
      break;
  }
}
