/**
 * "Make a post from these photos": collage of all photos on the active artboard, background and text colors from
 * the hero photo's palette, a title (AI when a key is set and the user confirms the send, otherwise a neutral
 * placeholder) and the handle. Everything lands as ordinary editable layers in ONE undo step.
 */
import { destinationLabel, runStructured } from '@/ai/client';
import { errorMessageKey, toAiError } from '@/ai/errors';
import { getSettings, isProviderReady } from '@/ai/keys';
import { buildPostTitleRequest } from '@/ai/prompts';
import { validatePostTitle } from '@/ai/schemas';
import { suggestLayouts } from '@/collage';
import { applyCollage } from '@/collage/apply';
import { ensureProxy } from '@/core/assets';
import { createTextLayer, getArtboard } from '@/core/doc';
import { addLayer, removeLayers } from '@/core/ops';
import { activeArtboard, editor } from '@/core/store';
import type { Fill, Id, PostDocument } from '@/core/types';
import type { LayoutCandidate, PhotoInfo } from '@/plugins/registry';
import { focusWithFaces, suggestHero } from '@/smart/analyze';
import { analyzeAsset } from '@/smart/client';
import { contrastRatio, extractPalette, parseColor, readableOn, rgbToHex, type RGB } from '@/smart/color';
import { t } from '@/i18n';
import { AI_HANDLE_ROLE, AI_TITLE_ROLE, newTitleLayer } from './actions';
import { assetImages } from './collect';
import { confirmSend, showBackgroundTask } from './sendPreview';

const MAX_PHOTOS = 20;

/* ---------- Pure helpers (tested) ---------- */

export interface PostColors {
  background: string;
  text: string;
}

/** Soft tint of the dominant color as background; the darkest readable palette color (or near black/white) as text. */
export function paletteColors(palette: { color: string; share: number }[]): PostColors {
  const rgbs = palette.map((p) => parseColor(p.color)).filter((c): c is RGB => !!c);
  const dominant = rgbs[0] ?? [240, 240, 240];
  const mix = (c: RGB, w: RGB, k: number): RGB => [
    c[0] + (w[0] - c[0]) * k,
    c[1] + (w[1] - c[1]) * k,
    c[2] + (w[2] - c[2]) * k,
  ];
  const bg = mix(dominant, [255, 255, 255], 0.86);
  const candidates = rgbs
    .map((c) => ({ c, ratio: contrastRatio(c, bg) }))
    .filter((x) => x.ratio >= 4.5)
    .sort((a, b) => b.ratio - a.ratio);
  const textRgb = candidates[0] ? mix(candidates[0].c, [0, 0, 0], 0.25) : parseColor(readableOn(bg))!;
  return { background: rgbToHex(bg), text: rgbToHex(textRgb) };
}

export interface PostLayout {
  pad: number;
  title: { x: number; y: number; width: number; height: number; fontSize: number };
  handle: { x: number; y: number; width: number; height: number; fontSize: number } | null;
  /** Area handed to the collage engine and the y offset to add to its cells. */
  collage: { width: number; height: number; padding: number; gap: number; offsetY: number };
}

export function computePostLayout(width: number, height: number, hasHandle: boolean): PostLayout {
  const unit = Math.min(width, height);
  const pad = Math.round(unit * 0.05);
  const titleH = Math.round(height * 0.15);
  const handleH = hasHandle ? Math.round(unit * 0.06) : 0;
  const titleBottom = pad + titleH;
  return {
    pad,
    title: { x: pad, y: pad, width: width - pad * 2, height: titleH, fontSize: Math.round(unit * 0.075) },
    handle: hasHandle
      ? {
          x: pad,
          y: height - pad - handleH,
          width: width - pad * 2,
          height: handleH,
          fontSize: Math.round(unit * 0.032),
        }
      : null,
    collage: {
      width,
      height: Math.max(1, height - titleBottom - handleH),
      padding: pad,
      gap: Math.max(4, Math.round(unit * 0.015)),
      offsetY: titleBottom - Math.round(pad / 2),
    },
  };
}

/** Move every cell down by dy (the collage area starts below the title). */
export function shiftCandidate(c: LayoutCandidate, dy: number): LayoutCandidate {
  return { ...c, cells: c.cells.map((cell) => ({ ...cell, rect: { ...cell.rect, y: cell.rect.y + dy } })) };
}

/* ---------- Steps ---------- */

function photoAssets(doc: PostDocument): Id[] {
  return Object.values(doc.assets)
    .filter((a) => a.mime.startsWith('image/') && a.width > 0 && a.height > 0)
    .map((a) => a.id)
    .slice(0, MAX_PHOTOS);
}

async function analyze(
  ids: Id[],
  doc: PostDocument,
): Promise<{ hero: number; focus: (PhotoInfo['focus'] | undefined)[] }> {
  const results = await Promise.all(ids.map((id) => analyzeAsset(id).catch(() => null)));
  const valid = results.map((r, i) => ({ r, i })).filter((x) => !!x.r);
  const hero = valid.length
    ? valid[
        suggestHero(
          valid.map((x) => x.r!),
          valid.map((x) => doc.assets[ids[x.i]!]!.width / doc.assets[ids[x.i]!]!.height),
        )
      ]!.i
    : 0;
  return { hero, focus: results.map((r) => (r ? focusWithFaces(r) : undefined)) };
}

async function heroPalette(assetId: Id): Promise<{ color: string; share: number }[]> {
  try {
    const bmp = await ensureProxy(assetId);
    const w = 96;
    const h = Math.max(1, Math.round((bmp.height / bmp.width) * w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    ctx.drawImage(bmp, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    return extractPalette({ data: img.data, width: w, height: h }, 5);
  } catch {
    return [];
  }
}

/** AI title with the send preview; null when no key, cancelled or failed (the placeholder is used then). */
async function aiTitle(assetIds: Id[]): Promise<string | null> {
  if (!isProviderReady()) return null;
  const images = await assetImages(assetIds).catch(() => []);
  if (!images.length) return null;
  const req = buildPostTitleRequest({ language: getSettings().language, images });
  if (!(await confirmSend(req, destinationLabel()))) return null;
  const ctrl = new AbortController();
  const hide = showBackgroundTask({ label: t('ai.makePost.writingTitle'), cancel: () => ctrl.abort() });
  try {
    return (await runStructured(req, validatePostTitle, ctrl.signal)).title;
  } catch (e) {
    const err = toAiError(e);
    if (err.kind !== 'aborted')
      editor().toast(
        `${t(errorMessageKey(err.kind, getSettings().provider))} ${t('ai.makePost.placeholderUsed')}`,
        'error',
      );
    return null;
  } finally {
    hide();
  }
}

let running = false;

export async function makePost(): Promise<void> {
  if (running) return;
  const s = editor();
  const ids = photoAssets(s.doc);
  if (!ids.length) {
    s.toast(t('ai.makePost.noPhotos'), 'info');
    return;
  }
  running = true;
  try {
    const artboardId = activeArtboard().id;
    const { hero, focus } = await analyze(ids, s.doc);
    const heroFirst = [ids[hero]!, ...ids.filter((_, i) => i !== hero)];
    const palette = await heroPalette(ids[hero]!);
    const title = await aiTitle(heroFirst);
    const colors = paletteColors(palette);

    const doc = editor().doc;
    const ab = getArtboard(doc, artboardId);
    if (!ab) return;
    const handle = doc.settings.handle.trim();
    const layout = computePostLayout(ab.width, ab.height, !!handle);
    const present = ids.filter((id) => !!doc.assets[id]);
    if (!present.length) return;
    const photos: PhotoInfo[] = present.map((id) => ({
      assetId: id,
      width: doc.assets[id]!.width,
      height: doc.assets[id]!.height,
      focus: focus[ids.indexOf(id)],
    }));
    const heroIdx = present.indexOf(ids[hero]!);
    const input = {
      photos,
      width: layout.collage.width,
      height: layout.collage.height,
      gap: layout.collage.gap,
      padding: layout.collage.padding,
      hero: heroIdx >= 0 ? heroIdx : undefined,
      seed: 1,
    };
    const candidate: LayoutCandidate =
      photos.length >= 2 ? (suggestLayouts(input, 1)[0] ?? singleCell(input)) : singleCell(input);
    const shifted = shiftCandidate(candidate, layout.collage.offsetY);
    const background: Fill = { type: 'solid', color: colors.background };
    const titleText = title ?? t('ai.makePost.placeholder');
    const titleLayer = newTitleLayer(ab, titleText, {
      color: colors.text,
      fontSize: layout.title.fontSize,
      verticalAlign: 'bottom',
    });
    const { x, y, width, height } = layout.title;
    Object.assign(titleLayer.transform, { x, y, width, height });
    const handleLayer = layout.handle
      ? createTextLayer(
          ab.id,
          {
            x: layout.handle.x,
            y: layout.handle.y,
            width: layout.handle.width,
            height: layout.handle.height,
          },
          handle,
          {
            name: t('ai.layerNames.handle'),
            role: AI_HANDLE_ROLE,
            fontSize: layout.handle.fontSize,
            fontWeight: 600,
            align: 'right',
            verticalAlign: 'middle',
            color: colors.text,
            opacity: 0.8,
          },
        )
      : null;

    editor().apply(t('ai.cmd.makePost'), (d) => {
      const old = Object.values(d.layers)
        .filter((l) => l.artboardId === artboardId && (l.role === AI_TITLE_ROLE || l.role === AI_HANDLE_ROLE))
        .map((l) => l.id);
      removeLayers(d, old);
      applyCollage(d, artboardId, shifted, photos, {
        cornerRadius: Math.round(Math.min(ab.width, ab.height) * 0.015),
        background,
        polaroid: false,
      });
      addLayer(d, titleLayer);
      if (handleLayer) addLayer(d, handleLayer);
    });
    editor().select([titleLayer.id]);
    editor().toast(t(title ? 'ai.makePost.done' : 'ai.makePost.donePlaceholder'), 'success');
  } catch (e) {
    console.warn('[ai] make post failed', e);
    editor().toast(t('ai.makePost.failed'), 'error');
  } finally {
    running = false;
  }
}

function singleCell(input: { width: number; height: number; padding: number }): LayoutCandidate {
  return {
    generatorId: 'single',
    cells: [
      {
        photo: 0,
        rect: {
          x: input.padding,
          y: input.padding,
          width: input.width - input.padding * 2,
          height: input.height - input.padding * 2,
        },
      },
    ],
  };
}
