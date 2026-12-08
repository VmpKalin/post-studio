/**
 * User templates: save an artboard as a reusable design with slots, and build it again with new content.
 * Pure over documents; blobs and IndexedDB live in storage.ts and the UI glue.
 */
import { coverCrop, createImageLayer, createShapeLayer, flattenArtboard, getArtboard } from '@/core/doc';
import { newId } from '@/core/ids';
import { addLayer } from '@/core/ops';
import type { AssetMeta, Fill, Id, ImageLayer, Layer, PostDocument, TextLayer } from '@/core/types';
import { isDark } from '../brand';
import { Builder, ROLE } from '../builder';
import { detectLanguage, highlightSpans } from '../code/highlight';
import type { BuildContext, SlotSpec, TemplateSpec } from '../types';

export interface UserTemplateSlot {
  layerId: Id;
  kind: 'text' | 'photo';
  key: string;
  label: string;
}

export interface UserTemplateAsset {
  meta: AssetMeta;
  blob: Blob;
}

/** Stored record. Layers keep their original ids (remapped on every build). */
export interface UserTemplateRecord {
  id: string;
  version: 1;
  name: string;
  createdAt: number;
  updatedAt: number;
  width: number;
  height: number;
  formatId: string;
  background: Fill;
  /** Artboard children order (bottom -> top). */
  rootIds: Id[];
  /** Every layer of the artboard, groups included. */
  layers: Layer[];
  slots: UserTemplateSlot[];
  /** Images that are part of the design (logos, decorations). Slot photos are not stored. */
  assets: UserTemplateAsset[];
  /** Small JPEG preview, or null. */
  thumbnail: Blob | null;
}

/** A slot candidate shown in the save dialog. */
export interface SlotChoice extends UserTemplateSlot {
  enabled: boolean;
  /** Short preview of the content (text) or the layer name (photo). */
  sample: string;
}

const AUTO_OFF_ROLES = new Set<string>([
  ROLE.logo,
  ROLE.handle,
  'frame-handle',
  ROLE.codeLines,
  'tpl-code-file',
]);

/** Text and image layers of an artboard, top-level order, with suggested keys and labels. */
export function autoSlots(doc: PostDocument, artboardId: Id): SlotChoice[] {
  const out: SlotChoice[] = [];
  const used = new Set<string>();
  let nText = 0;
  let nPhoto = 0;
  const uniqueKey = (k: string) => {
    let key = k;
    for (let i = 2; used.has(key); i++) key = `${k}${i}`;
    used.add(key);
    return key;
  };
  for (const id of flattenArtboard(doc, artboardId)) {
    const l = doc.layers[id];
    if (!l || (l.type !== 'text' && l.type !== 'image' && !(l.type === 'shape' && l.slot?.kind === 'photo')))
      continue;
    const kind = l.type === 'text' ? 'text' : 'photo';
    const key = uniqueKey(l.slot?.key ?? (kind === 'text' ? `text${++nText}` : `photo${++nPhoto}`));
    const label = (l.slot?.label ?? l.name).trim() || key;
    out.push({
      layerId: id,
      kind,
      key,
      label,
      enabled: !AUTO_OFF_ROLES.has(l.role ?? ''),
      sample: l.type === 'text' ? l.text.slice(0, 60) : l.name,
    });
  }
  return out;
}

/** Asset ids the saved design needs (non-slot images and blurred backgrounds). */
export function requiredAssetIds(doc: PostDocument, artboardId: Id, slots: UserTemplateSlot[]): Id[] {
  const slotIds = new Set(slots.filter((s) => s.kind === 'photo').map((s) => s.layerId));
  const ids = new Set<Id>();
  for (const id of flattenArtboard(doc, artboardId)) {
    const l = doc.layers[id];
    if (l?.type === 'image' && !slotIds.has(id)) ids.add(l.assetId);
  }
  const bg = getArtboard(doc, artboardId)?.background;
  if (bg?.type === 'image-blur') ids.add(bg.assetId);
  return [...ids];
}

/**
 * Snapshot of an artboard as a template record (without blobs and thumbnail). Enabled slot choices
 * are written into the layers' `slot`; other layers lose any slot they had.
 */
export function captureArtboard(
  doc: PostDocument,
  artboardId: Id,
  opts: { name: string; slots: SlotChoice[]; id?: string; now?: number },
): Omit<UserTemplateRecord, 'assets' | 'thumbnail'> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  const enabled = opts.slots.filter((s) => s.enabled);
  const byLayer = new Map(enabled.map((s) => [s.layerId, s]));
  const layers = flattenArtboard(doc, artboardId).map((id) => {
    const l = structuredClone(doc.layers[id]!) as Layer;
    delete l.slot;
    const s = byLayer.get(id);
    if (s) l.slot = { kind: s.kind, key: s.key, label: s.label.trim() || s.key };
    return l;
  });
  const now = opts.now ?? Date.now();
  return {
    id: opts.id ?? newId('tpl'),
    version: 1,
    name: opts.name.trim() || 'Template',
    createdAt: now,
    updatedAt: now,
    width: ab.width,
    height: ab.height,
    formatId: ab.formatId,
    background: structuredClone(ab.background),
    rootIds: [...ab.children],
    layers,
    slots: enabled.map(({ layerId, kind, key, label }) => ({
      layerId,
      kind,
      key,
      label: label.trim() || key,
    })),
  };
}

/** Syntax highlight again after the code of a highlighted layer changed. */
function rehighlight(l: TextLayer): void {
  if (!l.spans?.length) return;
  const lang = detectLanguage(l.text);
  const spans = highlightSpans(l.text, lang, isDark(l.color) ? 'light' : 'dark');
  if (spans.length) l.spans = spans;
  else delete l.spans;
}

/**
 * Template spec for a stored record. `assets` maps the record's asset ids to metas registered in the
 * runtime (they may have new ids). Unfilled photo slots become placeholders; unfilled text keeps the
 * saved text.
 */
export function userTemplateSpec(rec: UserTemplateRecord, assets: Record<Id, AssetMeta> = {}): TemplateSpec {
  const slotSpecs: SlotSpec[] = rec.slots.map((s) => {
    const layer = rec.layers.find((l) => l.id === s.layerId);
    const multiline = layer?.type === 'text' && (layer.text.includes('\n') || layer.text.length > 40);
    const code = layer?.type === 'text' && !!layer.spans?.length;
    return {
      key: s.key,
      kind: s.kind,
      label: s.label,
      optional: true,
      ...(multiline ? { multiline } : {}),
      ...(code ? { code, multiline: true } : {}),
    };
  });
  const defaults: Record<string, string> = {};
  for (const s of rec.slots) {
    const l = rec.layers.find((x) => x.id === s.layerId);
    if (l?.type === 'text') defaults[s.key] = l.text;
  }
  return {
    id: `user:${rec.id}`,
    labelKey: '',
    label: rec.name,
    descriptionKey: '',
    size: { width: rec.width, height: rec.height, formatId: rec.formatId },
    slots: () => slotSpecs,
    defaults: () => defaults,
    build: (ctx) => buildUserTemplate(ctx, rec, assets),
  };
}

function buildUserTemplate(ctx: BuildContext, rec: UserTemplateRecord, assets: Record<Id, AssetMeta>) {
  const b = new Builder(ctx, []);
  const d = ctx.d;
  const abId = b.artboardId;
  b.clear();
  const ab = getArtboard(d as PostDocument, abId)!;
  // A different artboard size (scratch builds): scale uniformly and center, like duplicateArtboard.
  const s = Math.min(ab.width / rec.width, ab.height / rec.height);
  const ox = (ab.width - rec.width * s) / 2;
  const oy = (ab.height - rec.height * s) / 2;

  const photoSlots = rec.slots.filter((x) => x.kind === 'photo');
  const firstPhoto = photoSlots.map((x) => ctx.content.photos[x.key]).find(Boolean);
  let bg = structuredClone(rec.background);
  if (bg.type === 'image-blur') {
    const meta = assets[bg.assetId] ?? firstPhoto;
    if (meta) {
      b.useAsset(meta);
      bg = { ...bg, assetId: meta.id, blur: bg.blur * s };
    } else bg = { type: 'solid', color: '#e5e7eb' };
  }
  b.background(bg);

  const idMap = new Map<Id, Id>(rec.layers.map((l) => [l.id, newId('l')]));
  const slotByLayer = new Map(rec.slots.map((x) => [x.layerId, x]));
  const byId = new Map(rec.layers.map((l) => [l.id, l]));

  const place = (oldId: Id, parentId: Id | null) => {
    const src = byId.get(oldId);
    if (!src) return;
    let l = structuredClone(src) as Layer;
    l.id = idMap.get(oldId)!;
    l.artboardId = abId;
    l.parentId = parentId;
    const tr = l.transform;
    l.transform = { ...tr, x: tr.x * s + ox, y: tr.y * s + oy, width: tr.width * s, height: tr.height * s };
    if (l.type === 'text') {
      l.fontSize *= s;
      l.letterSpacing *= s;
    }
    const slot = slotByLayer.get(oldId);
    if (slot?.kind === 'text' && l.type === 'text') {
      const v = ctx.content.text[slot.key];
      if (v !== undefined && v.trim() && v !== l.text) {
        l.text = v;
        rehighlight(l);
      }
    } else if (slot?.kind === 'photo') {
      l = photoLayer(b, l, ctx.content.photos[slot.key], assets);
    } else if (l.type === 'image') {
      const meta = assets[l.assetId];
      if (!meta) return; // the design image is missing: leave it out
      b.useAsset(meta);
      l.assetId = meta.id;
    }
    const children = l.type === 'group' ? l.children : [];
    if (l.type === 'group') l.children = [];
    addLayer(d, l, { parentId });
    for (const c of children) place(c, l.id);
  };
  for (const id of rec.rootIds) place(id, null);
  return { artboardIds: [abId] };
}

/** The layer for a photo slot: the new photo cover-cropped into the slot box, or a placeholder. */
function photoLayer(
  b: Builder,
  l: Layer,
  photo: AssetMeta | undefined,
  assets: Record<Id, AssetMeta>,
): Layer {
  const keep = {
    id: l.id,
    name: l.name,
    slot: l.slot,
    role: l.role,
    opacity: l.opacity,
    blendMode: l.blendMode,
    parentId: l.parentId,
  };
  const radius = 'cornerRadius' in l ? l.cornerRadius : 0;
  if (photo) {
    b.useAsset(photo);
    const img: ImageLayer = createImageLayer(l.artboardId, photo.id, l.transform);
    Object.assign(img, keep, { transform: { ...l.transform } });
    img.crop = coverCrop(photo.width, photo.height, l.transform.width, l.transform.height);
    img.cornerRadius = radius;
    if (l.type === 'image') {
      img.shadow = l.shadow;
      img.stroke = l.stroke;
    }
    return img;
  }
  // Saved image still available (older records) or a placeholder shape.
  if (l.type === 'image' && assets[l.assetId]) {
    b.useAsset(assets[l.assetId]!);
    return { ...l, assetId: assets[l.assetId]!.id };
  }
  if (l.type === 'shape') return l;
  const ph = createShapeLayer(l.artboardId, 'rect', l.transform, {
    fill: { type: 'solid', color: b.theme.dark ? '#2a2f37' : '#e5e7eb' },
    stroke: { enabled: false, color: '#000000', width: 2 },
    cornerRadius: radius,
  });
  Object.assign(ph, keep, { transform: { ...l.transform }, role: ROLE.placeholder });
  return ph;
}
