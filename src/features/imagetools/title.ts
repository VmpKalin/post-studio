/** Calm-region title placement: find a quiet box on the artboard (or inside one image) and put a title there. */
import { boundsOf, createTextLayer, getArtboard } from '@/core/doc';
import { addLayer, updateLayer } from '@/core/ops';
import { editor } from '@/core/store';
import type { Id, PostDocument, Rect } from '@/core/types';
import { t } from '@/i18n';
import { analyzeAsset } from '@/smart/client';
import { findCalmRegionAsync } from '@/smart/calmClient';
import { chooseFixColor, sampleLuminances } from '@/smart/contrast';
import { isShown, paletteFor, paletteSource } from './palette';
import { imageDataUrl, pixelsIn, renderArtboardPixels } from './pixels';
import { scopeKey, setSuggestion, useImageTools, type TitleSuggestion } from './state';
import { textLayersOf } from './contrastCheck';

export const TITLE_ROLE = 'imagetools-title';

/** Text layer a "place title" moves: one placed earlier by this tool, else the largest text. */
export function pickTitleTarget(doc: PostDocument, artboardId: Id): Id | null {
  const texts = textLayersOf(doc, artboardId);
  const own = texts.find((l) => l.role === TITLE_ROLE);
  if (own) return own.id;
  let best: Id | null = null;
  let size = 0;
  for (const l of texts) {
    if (!l.locked && l.fontSize > size) {
      size = l.fontSize;
      best = l.id;
    }
  }
  return best;
}

function clampToArtboard(r: Rect, w: number, h: number): Rect | null {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(w, r.x + r.width);
  const y1 = Math.min(h, r.y + r.height);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** Faces of the artboard's images, normalized to the artboard (empty when no detector result exists). */
async function facesOnArtboard(doc: PostDocument, artboardId: Id, w: number, h: number): Promise<Rect[]> {
  const out: Rect[] = [];
  const images = Object.values(doc.layers).filter(
    (l) => l.type === 'image' && l.artboardId === artboardId && isShown(doc, l),
  );
  await Promise.all(
    images.map(async (l) => {
      if (l.type !== 'image') return;
      try {
        const a = await analyzeAsset(l.assetId);
        for (const f of a.faces) {
          const fx = (f.x - l.crop.x) / l.crop.width;
          const fy = (f.y - l.crop.y) / l.crop.height;
          const tr = l.transform;
          out.push({
            x: (tr.x + fx * tr.width) / w,
            y: (tr.y + fy * tr.height) / h,
            width: ((f.width / l.crop.width) * tr.width) / w,
            height: ((f.height / l.crop.height) * tr.height) / h,
          });
        }
      } catch {
        /* no analysis: no faces to avoid */
      }
    }),
  );
  return out;
}

/**
 * Analyze and store a suggestion for an artboard, optionally limited to one image layer. `targetLayerId`
 * forces which text layer will be moved (default: pickTitleTarget).
 */
export async function suggestTitle(
  artboardId: Id,
  scopeLayerId: Id | null,
  targetOverride?: Id,
): Promise<TitleSuggestion | null> {
  const key = scopeKey(artboardId, targetOverride ?? scopeLayerId);
  useImageTools.setState({ suggesting: key });
  try {
    const doc = editor().doc;
    const ab = getArtboard(doc, artboardId);
    if (!ab) return null;
    const targetLayerId =
      targetOverride && doc.layers[targetOverride]?.type === 'text'
        ? targetOverride
        : pickTitleTarget(doc, artboardId);
    const target = targetLayerId ? doc.layers[targetLayerId] : null;
    const art = await renderArtboardPixels(
      doc,
      artboardId,
      360,
      new Set(targetLayerId ? [targetLayerId] : []),
    );

    let within: Rect | undefined;
    const scope = scopeLayerId ? doc.layers[scopeLayerId] : null;
    if (scope) {
      const b = clampToArtboard(boundsOf(scope.transform), ab.width, ab.height);
      if (!b) return null;
      within = {
        x: b.x / ab.width,
        y: b.y / ab.height,
        width: b.width / ab.width,
        height: b.height / ab.height,
      };
    }
    const region = within ?? { x: 0, y: 0, width: 1, height: 1 };
    const regionArea = region.width * ab.width * region.height * ab.height;

    // Keep an existing title's size and shape (it only moves); a new title gets a free choice.
    let aspects: number[] | undefined;
    let minArea: number | undefined;
    let maxArea: number | undefined;
    if (target) {
      const tr = target.transform;
      aspects = [Math.max(0.5, Math.min(12, tr.width / Math.max(1, tr.height)))];
      const share = Math.max(0.02, Math.min(0.6, (tr.width * tr.height) / regionArea));
      minArea = share;
      maxArea = share;
    }
    const avoid = await facesOnArtboard(doc, artboardId, ab.width, ab.height);
    const res = await findCalmRegionAsync(art.image, { within, avoid, aspects, minArea, maxArea });
    if (!res) return null;
    const rect: Rect = {
      x: Math.round(res.rect.x * ab.width),
      y: Math.round(res.rect.y * ab.height),
      width: Math.round(res.rect.width * ab.width),
      height: Math.round(res.rect.height * ab.height),
    };

    const src = paletteSource(doc, artboardId, scope?.type === 'image' ? scope.id : null);
    const palette = src ? await paletteFor(src.assetId, src.crop).catch(() => []) : [];
    const lums = sampleLuminances(pixelsIn(art, rect) ?? new Uint8ClampedArray(0));
    const fix = chooseFixColor(lums, palette, 3);

    const suggestion: TitleSuggestion = {
      artboardId,
      scopeLayerId,
      targetLayerId,
      rect,
      calmness: res.calmness,
      color: fix.color,
      pill: fix.pill,
      previewUrl: await imageDataUrl(art.image),
      previewWidth: art.image.width,
      previewHeight: art.image.height,
    };
    setSuggestion(suggestion);
    return suggestion;
  } finally {
    if (useImageTools.getState().suggesting === key) useImageTools.setState({ suggesting: null });
  }
}

/** Move the target text into the suggested box, or add a new title there (one undo step). Selects it. */
export function placeTitle(s: TitleSuggestion): Id | null {
  const st = editor();
  const target = s.targetLayerId ? st.doc.layers[s.targetLayerId] : null;
  let id: Id | null = null;
  st.apply(t('imagetools.title.command'), (d) => {
    if (target?.type === 'text' && d.layers[target.id]) {
      id = target.id;
      updateLayer(d, target.id, {
        transform: { ...target.transform, ...s.rect, rotation: 0 },
        color: s.color,
        ...(s.pill ? { pill: { ...target.pill, enabled: true, color: s.pill } } : {}),
      });
      return;
    }
    const lines = s.rect.width / s.rect.height < 2.2 ? 2 : 1;
    const layer = createTextLayer(s.artboardId, s.rect, t('imagetools.title.placeholder'), {
      fontSize: Math.max(16, Math.round((s.rect.height / lines) * 0.7)),
      fontWeight: 800,
      lineHeight: 1.1,
      align: 'center',
      verticalAlign: 'middle',
      autoFit: true,
      color: s.color,
      role: TITLE_ROLE,
    });
    if (s.pill) layer.pill = { ...layer.pill, enabled: true, color: s.pill };
    addLayer(d, layer);
    id = layer.id;
  });
  if (id) {
    st.select([id]);
    setSuggestion(null);
  }
  return id;
}
