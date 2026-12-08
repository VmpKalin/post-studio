/**
 * Auto-redact suggestions: findings (OCR text matches, faces) mapped to artboard boxes, merged,
 * filtered against existing redactions, and turned into effect layers in one command. Pure, unit tested.
 */
import type { Draft } from 'immer';
import { createEffectLayer, getArtboard } from '@/core/doc';
import { addLayer, syncGroupBounds } from '@/core/ops';
import type { EffectKind, EffectLayer, Id, Layer, PostDocument, Rect, Transform } from '@/core/types';
import { t } from '@/i18n';
import type { FaceBox } from '@/smart/ml/vision';
import type { Finding, FindingKind } from './detectors';
import {
  aabb,
  area,
  clipUnit,
  expandRect,
  intersectArea,
  iou,
  pxToUnit,
  sourceToCrop,
  unionRect,
  unitToArtboard,
  type RedactBox,
} from './geometry';

export type SuggestionStatus = 'pending' | 'accepted' | 'rejected';

export interface Suggestion {
  id: string;
  kind: FindingKind;
  /** Matched text (empty for faces). Kept in memory only, shown masked. */
  text: string;
  box: RedactBox;
  /** 0..1 */
  confidence: number;
  status: SuggestionStatus;
}

/** Where pixels came from: a layer box (or the artboard) and the size of the analyzed image. */
export interface PixelFrame {
  /** Box in artboard space that the analyzed pixels fill (flip and rotation applied). */
  transform: Transform;
  /** Size in pixels of the image the boxes refer to. */
  width: number;
  height: number;
}

let seq = 0;
const nextId = () => `sg${++seq}`;

/** OCR findings (pixel boxes in the analyzed image) -> artboard suggestions. Parts outside are clipped. */
export function findingsToSuggestions(findings: Finding[], frame: PixelFrame): Suggestion[] {
  const out: Suggestion[] = [];
  for (const f of findings) {
    const unit = clipUnit(pxToUnit(f.box, frame.width, frame.height));
    if (!unit) continue;
    out.push({
      id: nextId(),
      kind: f.kind,
      text: f.text,
      box: unitToArtboard(frame.transform, unit),
      confidence: f.confidence,
      status: 'pending',
    });
  }
  return out;
}

/** Margins added around a detected face so hair, ears and chin are covered too. */
export const FACE_PAD_X = 0.12;
export const FACE_PAD_Y = 0.22;

/**
 * Faces (normalized to the whole source image) -> artboard suggestions for an image layer with a crop.
 * Faces outside the visible crop are dropped, partly visible ones clipped.
 */
export function facesToSuggestions(
  faces: FaceBox[],
  layer: { transform: Transform; crop: Rect },
): Suggestion[] {
  const out: Suggestion[] = [];
  for (const f of faces) {
    const padded = expandRect(f, FACE_PAD_X, FACE_PAD_Y);
    const unit = clipUnit(sourceToCrop(padded, layer.crop));
    if (!unit) continue;
    // Skip faces that are mostly cut off by the crop (only a sliver of padding is visible).
    const visible = clipUnit(sourceToCrop(f, layer.crop));
    if (!visible || area(visible) < area(sourceToCrop(f, layer.crop)) * 0.25) continue;
    out.push({
      id: nextId(),
      kind: 'face',
      text: '',
      box: unitToArtboard(layer.transform, unit),
      confidence: f.score,
      status: 'pending',
    });
  }
  return out;
}

export const KIND_PRIORITY: FindingKind[] = [
  'secret',
  'url-token',
  'iban',
  'card',
  'email',
  'phone',
  'ip',
  'face',
  'name',
];

const rank = (k: FindingKind) => {
  const i = KIND_PRIORITY.indexOf(k);
  return i < 0 ? KIND_PRIORITY.length : i;
};

/**
 * Merge duplicates: boxes of the same kind that overlap a lot become one box (their union);
 * a box mostly inside a more important one is dropped.
 */
export function mergeSuggestions(list: Suggestion[]): Suggestion[] {
  const sorted = [...list].sort((a, b) => rank(a.kind) - rank(b.kind) || b.confidence - a.confidence);
  const kept: Suggestion[] = [];
  for (const s of sorted) {
    const sb = aabb(s.box);
    let merged = false;
    for (let i = 0; i < kept.length; i++) {
      const k = kept[i]!;
      const kb = aabb(k.box);
      const inter = intersectArea(sb, kb);
      if (!inter) continue;
      const smaller = Math.min(area(sb), area(kb)) || 1;
      const sameKind = k.kind === s.kind && k.box.rotation === s.box.rotation;
      if (sameKind && (iou(sb, kb) > 0.5 || inter / smaller > 0.8)) {
        const u = k.box.rotation
          ? area(kb) >= area(sb)
            ? k.box
            : s.box
          : { ...unionRect(kb, sb), rotation: 0 };
        kept[i] = {
          ...k,
          box: u,
          text: k.text.length >= s.text.length ? k.text : s.text,
          confidence: Math.max(k.confidence, s.confidence),
        };
        merged = true;
        break;
      }
      // A less important finding inside a more important one (e.g. an email inside a URL with a token).
      if (!sameKind && inter / (area(sb) || 1) > 0.8) {
        merged = true;
        break;
      }
    }
    if (!merged) kept.push(s);
  }
  return sortReadingOrder(kept);
}

/** Top to bottom, then left to right (rows within half a box height count as one line). */
export function sortReadingOrder(list: Suggestion[]): Suggestion[] {
  return [...list].sort((a, b) => {
    const ay = a.box.y + a.box.height / 2;
    const by = b.box.y + b.box.height / 2;
    const tol = Math.min(a.box.height, b.box.height) / 2;
    if (Math.abs(ay - by) > tol) return ay - by;
    return a.box.x - b.box.x;
  });
}

/** Drop suggestions already covered (by `threshold` of their area) by existing effect layers. */
export function dropCovered(list: Suggestion[], covers: RedactBox[], threshold = 0.8): Suggestion[] {
  if (!covers.length) return list;
  const coverRects = covers.map(aabb);
  return list.filter((s) => {
    const r = aabb(s.box);
    const a = area(r) || 1;
    return !coverRects.some((c) => intersectArea(r, c) / a >= threshold);
  });
}

/** Visible effect layers of an artboard as boxes (existing redactions, blurs, pixelations). */
export function existingCovers(doc: PostDocument, artboardId: Id): RedactBox[] {
  return Object.values(doc.layers)
    .filter((l): l is EffectLayer => l.type === 'effect' && l.artboardId === artboardId && l.visible)
    .map((l) => ({
      x: l.transform.x,
      y: l.transform.y,
      width: l.transform.width,
      height: l.transform.height,
      rotation: l.transform.rotation,
    }));
}

const MASKED_KINDS = new Set<FindingKind>(['secret', 'url-token', 'iban', 'card']);

/** Text for the suggestion list: secrets show only their start and end. */
export function maskText(kind: FindingKind, text: string): string {
  const s = text.trim();
  if (!MASKED_KINDS.has(kind) || s.length <= 8) return s;
  return `${s.slice(0, 4)}...${s.slice(-2)}`;
}

/* ---------- Accept: suggestions -> effect layers ---------- */

export interface RedactStyles {
  /** Effect used for text findings. */
  textStyle: EffectKind;
  /** Effect used for faces. */
  faceStyle: EffectKind;
}

/** Effect strength scaled to the box so small text and large faces are both unreadable. */
export function effectAmount(kind: EffectKind, isFace: boolean, box: Rect): number {
  const short = Math.max(1, Math.min(box.width, box.height));
  if (kind === 'blur') return Math.round(isFace ? Math.max(12, short * 0.18) : Math.max(8, short * 0.6));
  if (kind === 'pixelate') return Math.round(isFace ? Math.max(8, short / 7) : Math.max(6, short / 2.5));
  return 0;
}

export const AUTOREDACT_ROLE = 'autoredact';

/** Build one effect layer per suggestion (not added to the document yet). */
export function buildRedactLayers(list: Suggestion[], styles: RedactStyles, artboardId: Id): EffectLayer[] {
  return list.map((s) => {
    const isFace = s.kind === 'face';
    const kind = isFace ? styles.faceStyle : styles.textStyle;
    const b = s.box;
    const layer = createEffectLayer(artboardId, kind, {
      x: Math.round(b.x * 100) / 100,
      y: Math.round(b.y * 100) / 100,
      width: Math.max(1, Math.round(b.width * 100) / 100),
      height: Math.max(1, Math.round(b.height * 100) / 100),
    });
    layer.transform.rotation = b.rotation;
    layer.name = t('autoredact.layerName', {
      effect: t(`names.effect.${kind}`),
      kind: t(`autoredact.kinds.${s.kind}`),
    });
    layer.role = AUTOREDACT_ROLE;
    if (isFace) layer.shape = 'ellipse';
    else layer.cornerRadius = kind === 'redact' ? Math.round(Math.min(b.height * 0.15, 6)) : 0;
    const amount = effectAmount(kind, isFace, b);
    if (amount) layer.amount = amount;
    return layer;
  });
}

/**
 * Add redaction layers to a document draft. With an anchor layer they go right above it inside the
 * same parent (so groups and masks apply the same way); otherwise on top of the artboard.
 */
export function insertRedactLayers(d: Draft<PostDocument>, layers: EffectLayer[], anchorId: Id | null): void {
  if (!layers.length) return;
  const anchor = anchorId ? (d.layers[anchorId] as Layer | undefined) : undefined;
  const artboardId = layers[0]!.artboardId;
  if (anchor && anchor.artboardId === artboardId) {
    const parentId = anchor.parentId && d.layers[anchor.parentId] ? anchor.parentId : null;
    const siblings = parentId
      ? (d.layers[parentId] as Extract<Layer, { type: 'group' }>).children
      : (getArtboard(d as PostDocument, artboardId)?.children ?? []);
    let index = siblings.indexOf(anchor.id) + 1;
    if (index > 0) {
      for (const l of layers) addLayer(d, { ...l, parentId }, { parentId, index: index++ });
      if (parentId) syncGroupBounds(d);
      return;
    }
  }
  if (!getArtboard(d as PostDocument, artboardId)) return;
  for (const l of layers) addLayer(d, l);
}
