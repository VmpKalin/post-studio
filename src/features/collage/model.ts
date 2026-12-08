/**
 * Collage feature state and actions (not part of the document; the result is normal layers).
 */
import { create } from 'zustand';
import {
  coverCrop,
  createArtboard,
  createImageLayer,
  createTextLayer,
  getArtboard,
  imageAssets,
} from '@/core/doc';
import { addArtboard, addLayer } from '@/core/ops';
import { activeArtboard, editor } from '@/core/store';
import type { Fill, Id, ImageLayer, PostDocument } from '@/core/types';
import type { LayoutCandidate, LayoutInput, PhotoInfo } from '@/plugins/registry';
import { suggestLayouts } from '@/collage';
import { applyCollage, COLLAGE_ROLE, type CollageStyle } from '@/collage/apply';
import { focusWithFaces, suggestHero } from '@/smart/analyze';
import { analyzeAsset, type AnalysisResult } from '@/smart/client';
import { detectFaces, FACE_MODEL, hasFaceConsent } from '@/smart/ml/faces';
import { ensureModelConsent } from '@/smart/ml/models';
import { t } from '@/i18n';
import { rng, shuffle } from '@/collage/util';

export interface CollageState {
  /** Asset ids used as collage photos, in order. */
  assetIds: Id[];
  /** Asset id of the hero, or null = automatic. */
  heroAssetId: Id | null;
  suggestedHeroAssetId: Id | null;
  /** Asset ids pinned to their current position when shuffling. */
  locked: Id[];
  gap: number;
  padding: number;
  radius: number;
  background: Fill;
  seed: number;
  variants: LayoutCandidate[];
  selectedVariant: number;
  focus: Record<Id, PhotoInfo['focus']>;
  analyzing: boolean;
  /** Faces were detected (model allowed) and feed smart crop and the hero choice. */
  facesUsed: boolean;
}

export const useCollage = create<CollageState>(() => ({
  assetIds: [],
  heroAssetId: null,
  suggestedHeroAssetId: null,
  locked: [],
  gap: 16,
  padding: 32,
  radius: 12,
  background: { type: 'solid', color: '#ffffff' },
  seed: 1,
  variants: [],
  selectedVariant: -1,
  focus: {},
  analyzing: false,
  facesUsed: false,
}));

const set = useCollage.setState;
const get = useCollage.getState;

/** Assets used by image layers of the active artboard, or all project assets when it has none. */
export function defaultPhotoIds(doc: PostDocument, artboardId: Id): Id[] {
  const ab = getArtboard(doc, artboardId);
  const onArtboard = Object.values(doc.layers)
    .filter((l): l is ImageLayer => l.type === 'image' && l.artboardId === artboardId)
    .map((l) => l.assetId);
  const ids = onArtboard.length >= 2 ? onArtboard : imageAssets(doc).map((a) => a.id);
  return [...new Set(ids)]
    .filter((id) => !!doc.assets[id])
    .slice(0, 20)
    .filter(() => !!ab);
}

export function photosFor(doc: PostDocument, ids: Id[]): PhotoInfo[] {
  const { focus } = get();
  return ids.map((id) => ({
    assetId: id,
    width: doc.assets[id]!.width,
    height: doc.assets[id]!.height,
    focus: focus[id],
  }));
}

function heroIndex(ids: Id[]): number | undefined {
  const { heroAssetId, suggestedHeroAssetId } = get();
  const h = heroAssetId ?? suggestedHeroAssetId;
  const i = h ? ids.indexOf(h) : -1;
  return i >= 0 ? i : undefined;
}

export function layoutInput(
  doc: PostDocument,
  width: number,
  height: number,
  ids = get().assetIds,
): LayoutInput {
  const s = get();
  return {
    photos: photosFor(doc, ids),
    width,
    height,
    gap: s.gap,
    padding: s.padding,
    hero: heroIndex(ids),
    seed: s.seed,
  };
}

/** Recompute the variant list for the active artboard. */
export function regenerate(): void {
  const { doc } = editor();
  const ab = activeArtboard();
  const ids = get().assetIds.filter((id) => !!doc.assets[id]);
  if (ids.length < 2) {
    set({ variants: [], selectedVariant: -1 });
    return;
  }
  const variants = suggestLayouts(layoutInput(doc, ab.width, ab.height, ids), 6);
  set({ variants, selectedVariant: -1 });
}

/** Add detected faces (normalized) to a cached analysis without mutating the cache. */
async function withFaces(id: Id, r: AnalysisResult): Promise<AnalysisResult> {
  const faces = await detectFaces(id).catch(() => null);
  return faces ? { ...r, faces: faces.map(({ x, y, width, height }) => ({ x, y, width, height })) } : r;
}

/**
 * Analyze photos (focus, faces, sharpness) to improve smart crop and the hero suggestion.
 * Faces are used when the user already allowed the face model (or `faces` is set after consent):
 * they become the crop focus so faces stay inside cells, and photos with faces are preferred as hero.
 */
export async function analyzePhotos(opts: { faces?: boolean } = {}): Promise<void> {
  const ids = get().assetIds;
  if (!ids.length) return;
  set({ analyzing: true });
  const useFaces = (opts.faces ?? false) || hasFaceConsent();
  try {
    const { doc } = editor();
    const results = await Promise.all(
      ids.map(async (id) => {
        const r = await analyzeAsset(id).catch(() => null);
        return r && useFaces ? withFaces(id, r) : r;
      }),
    );
    const focus: Record<Id, PhotoInfo['focus']> = { ...get().focus };
    results.forEach((r, i) => {
      if (r) focus[ids[i]!] = focusWithFaces(r);
    });
    const valid = results.map((r, i) => ({ r, id: ids[i]! })).filter((x) => !!x.r);
    const withFace = valid.filter((x) => x.r!.faces.length > 0);
    const pool = withFace.length ? withFace : valid;
    const hero = pool.length
      ? pool[
          suggestHero(
            pool.map((x) => x.r!),
            pool.map((x) => doc.assets[x.id]!.width / doc.assets[x.id]!.height),
          )
        ]!.id
      : null;
    set({ focus, suggestedHeroAssetId: hero, facesUsed: useFaces });
  } finally {
    set({ analyzing: false });
  }
  regenerate();
}

/** "Detect faces for better crops": ask for the face model once, then re-analyze with faces. */
export async function detectFacesForCollage(): Promise<void> {
  if (!(await ensureModelConsent(FACE_MODEL))) return;
  const applied = get().selectedVariant;
  await analyzePhotos({ faces: true });
  if (applied >= 0 && get().variants.length) applyVariant(Math.min(applied, get().variants.length - 1));
}

export function initCollage(): void {
  const s = editor();
  const ids = defaultPhotoIds(s.doc, s.activeArtboardId);
  set({ assetIds: ids, locked: [], heroAssetId: null, selectedVariant: -1 });
  regenerate();
  void analyzePhotos();
}

export function style(): CollageStyle {
  const s = get();
  return { cornerRadius: s.radius, background: s.background, polaroid: false };
}

/** Apply variant i to the active artboard as one undoable command. */
export function applyVariant(i: number): void {
  const s = get();
  const v = s.variants[i];
  if (!v) return;
  const { doc } = editor();
  const ab = activeArtboard();
  const photos = photosFor(doc, s.assetIds);
  let ids: Id[] = [];
  editor().apply(t('collage.cmdApply'), (d) => {
    ids = applyCollage(d, ab.id, v, photos, style());
  });
  editor().select([]);
  set({ selectedVariant: i });
  void ids;
}

/** Shuffle photo order (locked photos keep their slot) and regenerate. */
export function shufflePhotos(): void {
  const s = get();
  const rand = rng(s.seed * 7 + 13);
  const free = s.assetIds.filter((id) => !s.locked.includes(id));
  const shuffled = shuffle(free, rand);
  let k = 0;
  const next = s.assetIds.map((id) => (s.locked.includes(id) ? id : shuffled[k++]!));
  set({ assetIds: next, seed: s.seed + 1 });
  regenerate();
  if (s.selectedVariant >= 0) applyVariant(Math.min(s.selectedVariant, get().variants.length - 1));
}

export function swapPhotos(a: Id, b: Id): void {
  const ids = [...get().assetIds];
  const i = ids.indexOf(a);
  const j = ids.indexOf(b);
  if (i < 0 || j < 0 || i === j) return;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  set({ assetIds: ids });
  const sel = get().selectedVariant;
  regenerate();
  if (sel >= 0) applyVariant(Math.min(sel, get().variants.length - 1));
}

export function toggleLock(id: Id): void {
  const locked = get().locked;
  set({ locked: locked.includes(id) ? locked.filter((x) => x !== id) : [...locked, id] });
}

export function togglePhoto(id: Id): void {
  const ids = get().assetIds;
  set({ assetIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  regenerate();
}

export function setHero(id: Id | null): void {
  set({ heroAssetId: id });
  regenerate();
}

export function setOption(
  patch: Partial<Pick<CollageState, 'gap' | 'padding' | 'radius' | 'background'>>,
): void {
  set(patch);
  const sel = get().selectedVariant;
  regenerate();
  if (sel >= 0) applyVariant(Math.min(sel, get().variants.length - 1));
}

/* ---------- Carousel ---------- */

export interface CarouselOptions {
  slides: number;
  title: string;
  cta: string;
  cover: boolean;
  ctaSlide: boolean;
}

/** Split photos into K slides with a consistent style; optional cover and CTA slides. */
export function makeCarousel(opts: CarouselOptions): void {
  const s = get();
  const { doc } = editor();
  const ab = activeArtboard();
  const ids = s.assetIds.filter((id) => !!doc.assets[id]);
  if (!ids.length) return;
  const k = Math.max(1, Math.min(opts.slides, ids.length));
  const chunks: Id[][] = Array.from({ length: k }, () => []);
  ids.forEach((id, i) => chunks[Math.floor((i * k) / ids.length)]!.push(id));
  const handle = doc.settings.handle;
  let firstId: Id | null = null;
  editor().apply(t('collage.cmdCarousel'), (d) => {
    let index = d.artboards.findIndex((a) => a.id === ab.id) + 1;
    const newBoard = (name: string) => {
      const nb = createArtboard(ab.formatId, name, { width: ab.width, height: ab.height });
      nb.background = JSON.parse(JSON.stringify(s.background)) as Fill;
      addArtboard(d, nb, index++);
      firstId ??= nb.id;
      return nb;
    };
    const textColor = s.background.type === 'solid' && isDark(s.background.color) ? '#ffffff' : '#111111';
    if (opts.cover) {
      const cover = newBoard(t('collage.coverName'));
      const heroId = s.heroAssetId ?? s.suggestedHeroAssetId ?? ids[0]!;
      const pad = s.padding;
      const imgH = ab.height * 0.62;
      const meta = doc.assets[heroId]!;
      const img = createImageLayer(cover.id, heroId, {
        x: pad,
        y: pad,
        width: ab.width - 2 * pad,
        height: imgH - pad,
      });
      const focus = s.focus[heroId];
      const fc = focus ? { x: focus.x + focus.width / 2, y: focus.y + focus.height / 2 } : undefined;
      img.crop = coverCrop(meta.width, meta.height, img.transform.width, img.transform.height, fc);
      img.cornerRadius = s.radius;
      img.role = COLLAGE_ROLE;
      addLayer(d, img);
      const title = createTextLayer(
        cover.id,
        { x: pad, y: imgH + pad * 0.5, width: ab.width - 2 * pad, height: ab.height - imgH - pad * 2.5 },
        opts.title || t('collage.defaultTitle'),
        {
          fontSize: Math.round(ab.width * 0.075),
          fontWeight: 800,
          color: textColor,
          autoFit: true,
          role: 'carousel-title',
        },
      );
      addLayer(d, title);
      addLayer(
        d,
        createTextLayer(
          cover.id,
          { x: pad, y: ab.height - pad - 40, width: ab.width - 2 * pad, height: 40 },
          handle,
          {
            fontSize: 28,
            fontWeight: 600,
            color: textColor,
            align: 'right',
            role: 'frame-handle',
          },
        ),
      );
    }
    chunks.forEach((chunk, i) => {
      const slide = newBoard(`${t('collage.slideName')} ${i + 1}`);
      const photos = photosFor(doc, chunk);
      const input: LayoutInput = {
        photos,
        width: ab.width,
        height: ab.height,
        gap: s.gap,
        padding: s.padding,
        seed: s.seed + i,
      };
      if (photos.length === 1) {
        const p = photos[0]!;
        const fc = p.focus
          ? { x: p.focus.x + p.focus.width / 2, y: p.focus.y + p.focus.height / 2 }
          : undefined;
        const img = createImageLayer(slide.id, p.assetId, {
          x: s.padding,
          y: s.padding,
          width: ab.width - 2 * s.padding,
          height: ab.height - 2 * s.padding,
        });
        img.crop = coverCrop(p.width, p.height, img.transform.width, img.transform.height, fc);
        img.cornerRadius = s.radius;
        img.role = COLLAGE_ROLE;
        addLayer(d, img);
      } else {
        const best = suggestLayouts(input, 1, ['justified', 'mosaic', 'grid', 'hero'])[0];
        if (best) applyCollage(d, slide.id, best, photos, style());
        slide.background = JSON.parse(JSON.stringify(s.background)) as Fill;
      }
      addLayer(
        d,
        createTextLayer(
          slide.id,
          { x: ab.width - 140, y: ab.height - 56, width: 120, height: 36 },
          `${i + 1}/${k}`,
          {
            fontSize: 24,
            fontWeight: 700,
            color: '#ffffff',
            align: 'center',
            pill: { enabled: true, color: 'rgba(0,0,0,0.55)', paddingX: 14, paddingY: 6, radius: 18 },
            role: 'carousel-counter',
          },
        ),
      );
    });
    if (opts.ctaSlide) {
      const cta = newBoard(t('collage.ctaName'));
      const pad = s.padding * 2;
      addLayer(
        d,
        createTextLayer(
          cta.id,
          { x: pad, y: ab.height * 0.32, width: ab.width - 2 * pad, height: ab.height * 0.22 },
          opts.cta || t('collage.defaultCta'),
          {
            fontSize: Math.round(ab.width * 0.07),
            fontWeight: 800,
            align: 'center',
            verticalAlign: 'middle',
            color: textColor,
            autoFit: true,
            role: 'carousel-cta',
          },
        ),
      );
      addLayer(
        d,
        createTextLayer(
          cta.id,
          { x: pad, y: ab.height * 0.58, width: ab.width - 2 * pad, height: 60 },
          handle,
          {
            fontSize: 44,
            fontWeight: 700,
            align: 'center',
            color: '#2f6df6',
            role: 'frame-handle',
          },
        ),
      );
    }
  });
  if (firstId) editor().setActiveArtboard(firstId);
}

/** One wide image split into K seamless slides. */
export function makePanorama(assetId: Id, slides: number): void {
  const { doc } = editor();
  const ab = activeArtboard();
  const meta = doc.assets[assetId];
  if (!meta) return;
  const k = Math.max(2, Math.min(10, slides));
  // Visible source part: full height, width matching k slides of the artboard aspect.
  const totalAspect = (ab.width * k) / ab.height;
  const srcAspect = meta.width / meta.height;
  let cropX = 0,
    cropY = 0,
    cropW = 1,
    cropH = 1;
  if (srcAspect > totalAspect) {
    cropW = totalAspect / srcAspect;
    cropX = (1 - cropW) / 2;
  } else {
    cropH = srcAspect / totalAspect;
    cropY = (1 - cropH) / 2;
  }
  let firstId: Id | null = null;
  editor().apply(t('collage.cmdPanorama'), (d) => {
    let index = d.artboards.findIndex((a) => a.id === ab.id) + 1;
    for (let i = 0; i < k; i++) {
      const nb = createArtboard(ab.formatId, `${t('collage.panoramaName')} ${i + 1}`, {
        width: ab.width,
        height: ab.height,
      });
      addArtboard(d, nb, index++);
      firstId ??= nb.id;
      const img = createImageLayer(
        nb.id,
        assetId,
        { x: 0, y: 0, width: ab.width, height: ab.height },
        `${meta.name} ${i + 1}/${k}`,
      );
      img.crop = { x: cropX + (cropW * i) / k, y: cropY, width: cropW / k, height: cropH };
      img.role = 'panorama-slice';
      addLayer(d, img);
    }
  });
  if (firstId) editor().setActiveArtboard(firstId);
}

function isDark(color: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return false;
  const n = parseInt(m[1]!, 16);
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}
