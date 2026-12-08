/**
 * animateDocument(doc, artboardId, t): a derived document showing one artboard at time t.
 *
 * The result shares every untouched object with the input (structural sharing) and the input is never
 * mutated, so the renderer draws it unchanged. Per animated layer:
 * - dx / dy / scale (about the box center) / rotation change the transform; scale also scales font size,
 *   stroke widths, radii and shadows; opacity multiplies;
 * - a group's dx / dy / scale / rotation also move its descendants (transforms are in artboard space);
 * - text `reveal` slices characters (typewriter), words, or counts the first number up (counter);
 * - `sweep` grows a rect shape's width from the left, or acts as a left-to-right wipe (a synthetic group
 *   with a rect mask around the layer) for everything else;
 * - image Ken Burns (preset "kenBurns" or params.inside) zooms / pans inside the box through the crop.
 */
import { flattenArtboard, getArtboard } from '@/core/doc';
import type {
  GroupLayer,
  Id,
  ImageLayer,
  Layer,
  LayerAnimation,
  MaskLayer,
  PostDocument,
  TextLayer,
} from '@/core/types';
import { layoutText } from '@/render/text';
import { hasKeyframes, isIdentityValues, sample, type AnimValues } from './sample';
import { revealText, type RevealMode } from './textReveal';
import {
  center,
  growFromLeft,
  scaleLayerContent,
  transformAboutCenter,
  transformAboutPivot,
  zoomCrop,
} from './transform';

export type SweepMode = 'grow' | 'wipe';

/** Suffixes of synthetic layers created for wipes (never stored in the real document). */
export const WIPE_GROUP_SUFFIX = '__wipe';
export const WIPE_MASK_SUFFIX = '__wipeMask';

export function revealModeOf(anim: LayerAnimation | undefined): RevealMode {
  const p = anim?.preset?.params?.reveal;
  if (p === 'chars' || p === 'words' || p === 'counter') return p;
  switch (anim?.preset?.id) {
    case 'wordReveal':
      return 'words';
    case 'counter':
      return 'counter';
    default:
      return 'chars';
  }
}

export function sweepModeOf(l: Layer): SweepMode {
  const p = l.anim?.preset?.params?.sweep;
  if (p === 'grow' || p === 'wipe') return p;
  return l.type === 'shape' && l.kind === 'rect' ? 'grow' : 'wipe';
}

/** Ken Burns: scale and dx / dy act inside the image box (crop) instead of on the box. */
export function isInsideZoom(l: Layer): boolean {
  if (l.type !== 'image') return false;
  return l.anim?.preset?.id === 'kenBurns' || l.anim?.preset?.params?.inside === true;
}

const moves = (v: AnimValues) => v.dx !== 0 || v.dy !== 0 || v.scale !== 1 || v.rotation !== 0;

function revealTextLayer(l: TextLayer, reveal: number): TextLayer {
  const mode = revealModeOf(l.anim);
  const text = revealText(l.text, reveal, mode);
  if (text === l.text) return l;
  let out: TextLayer = { ...l, text };
  // Keep the size the full text would get, so autoFit does not grow the font while text appears.
  if (l.autoFit) {
    try {
      out = { ...out, fontSize: layoutText(l).fontSize, autoFit: false };
    } catch {
      /* measuring failed: keep autoFit */
    }
  }
  if (l.spans?.length) {
    out.spans =
      mode === 'counter'
        ? undefined
        : l.spans
            .filter((s) => s.start < text.length)
            .map((s) => (s.end > text.length ? { ...s, end: text.length } : s));
  }
  return out;
}

/** Apply a layer's own animated values (not its parents'). */
function applyOwn(l: Layer, v: AnimValues): Layer {
  let out: Layer = l;
  if (v.opacity !== 1) out = { ...out, opacity: Math.max(0, Math.min(1, out.opacity * v.opacity)) };
  if (out.type === 'text' && v.reveal < 1) out = revealTextLayer(out, v.reveal);
  if (moves(v)) {
    if (isInsideZoom(out)) {
      const img = out as ImageLayer;
      out = {
        ...img,
        crop: zoomCrop(img.crop, img.transform, v.scale, v.dx, v.dy),
        transform: v.rotation
          ? { ...img.transform, rotation: img.transform.rotation + v.rotation }
          : img.transform,
      };
    } else {
      out = scaleLayerContent(
        { ...out, transform: transformAboutCenter(out.transform, v.dx, v.dy, v.scale, v.rotation) },
        v.scale,
      );
    }
  }
  if (v.sweep < 1 && out.type !== 'effect' && out.type !== 'mask') {
    if (v.sweep <= 0) out = { ...out, opacity: 0 };
    else if (sweepModeOf(l) === 'grow') out = { ...out, transform: growFromLeft(out.transform, v.sweep) };
  }
  return out;
}

function depthOf(doc: PostDocument, l: Layer): number {
  let d = 0;
  let p = l.parentId ? doc.layers[l.parentId] : undefined;
  while (p && d < 64) {
    d++;
    p = p.parentId ? doc.layers[p.parentId] : undefined;
  }
  return d;
}

function descendants(doc: PostDocument, g: GroupLayer, out: Id[] = []): Id[] {
  for (const id of g.children) {
    const c = doc.layers[id];
    if (!c) continue;
    out.push(id);
    if (c.type === 'group') descendants(doc, c, out);
  }
  return out;
}

/** Wrap a layer in a synthetic group whose first child is a rect mask covering the revealed part. */
function wrapWipe(
  layers: Record<Id, Layer>,
  l: Layer,
  sweep: number,
): { group: GroupLayer; mask: MaskLayer } {
  const t = l.transform;
  const padX = Math.min(t.width, t.height) * 0.5;
  const padY = Math.max(t.width, t.height);
  // Mask box in the layer's rotated frame: from padX left of the box to sweep * width, much taller than
  // the layer (only x clips, so strokes and text overflow above / below stay visible).
  const w = t.width * sweep + padX;
  const h = t.height + 2 * padY;
  const localX = -t.width / 2 + (t.width * sweep - padX) / 2;
  const r = (t.rotation * Math.PI) / 180;
  const c = center(t);
  const mx = c.x + localX * Math.cos(r);
  const my = c.y + localX * Math.sin(r);
  const maskT = { ...t, x: mx - w / 2, y: my - h / 2, width: w, height: h, flipX: false, flipY: false };
  const gid = `${l.id}${WIPE_GROUP_SUFFIX}`;
  const mask: MaskLayer = {
    id: `${l.id}${WIPE_MASK_SUFFIX}`,
    type: 'mask',
    name: '',
    artboardId: l.artboardId,
    parentId: gid,
    visible: true,
    locked: true,
    opacity: 1,
    blendMode: 'normal',
    transform: maskT,
    shape: 'rect',
    cornerRadius: 0,
    points: [],
    invert: false,
  };
  const group: GroupLayer = {
    id: gid,
    type: 'group',
    name: '',
    artboardId: l.artboardId,
    parentId: l.parentId,
    visible: true,
    locked: true,
    opacity: 1,
    blendMode: 'normal',
    transform: { ...t },
    children: [mask.id, l.id],
  };
  layers[mask.id] = mask;
  layers[gid] = group;
  layers[l.id] = { ...l, parentId: gid };
  return { group, mask };
}

/** Derived document showing `artboardId` at time `t` (ms). Returns `doc` itself when nothing animates. */
export function animateDocument(doc: PostDocument, artboardId: Id, t: number): PostDocument {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return doc;
  const ids = flattenArtboard(doc, artboardId).filter((id) => hasKeyframes(doc.layers[id]?.anim));
  if (!ids.length) return doc;

  const layers: Record<Id, Layer> = { ...doc.layers };
  const groupMoves: { g: GroupLayer; v: AnimValues; depth: number }[] = [];
  const wipes: { id: Id; sweep: number }[] = [];
  let changed = false;

  for (const id of ids) {
    const l = doc.layers[id]!;
    const v = sample(l.anim, t);
    if (isIdentityValues(v)) continue;
    changed = true;
    layers[id] = applyOwn(l, v);
    if (l.type === 'group' && moves(v)) groupMoves.push({ g: l, v, depth: depthOf(doc, l) });
    if (v.sweep > 0 && v.sweep < 1 && l.type !== 'effect' && l.type !== 'mask' && sweepModeOf(l) === 'wipe')
      wipes.push({ id, sweep: v.sweep });
  }
  if (!changed) return doc;

  // Group motion moves descendants; inner groups first so outer groups move the already moved result.
  groupMoves.sort((a, b) => b.depth - a.depth);
  for (const { g, v } of groupMoves) {
    const pivot = center(g.transform);
    for (const id of descendants(doc, g)) {
      const c = layers[id];
      if (!c) continue;
      layers[id] = scaleLayerContent(
        { ...c, transform: transformAboutPivot(c.transform, pivot, v.dx, v.dy, v.scale, v.rotation) },
        v.scale,
      );
    }
  }

  let artboards = doc.artboards;
  if (wipes.length) {
    // Containers whose child lists change get copied once.
    const abChildren = [...ab.children];
    let abTouched = false;
    for (const { id, sweep } of wipes) {
      const l = layers[id]!;
      const { group } = wrapWipe(layers, l, sweep);
      if (l.parentId) {
        const parent = layers[l.parentId];
        if (parent?.type === 'group') {
          layers[parent.id] = { ...parent, children: parent.children.map((c) => (c === id ? group.id : c)) };
        }
      } else {
        const i = abChildren.indexOf(id);
        if (i >= 0) {
          abChildren[i] = group.id;
          abTouched = true;
        }
      }
    }
    if (abTouched)
      artboards = doc.artboards.map((a) => (a.id === ab.id ? { ...a, children: abChildren } : a));
  }

  return { ...doc, layers, artboards };
}
