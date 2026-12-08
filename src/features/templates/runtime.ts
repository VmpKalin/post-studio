/**
 * Glue between the pure template engine and the editor: brand kit loading, logo and photo assets,
 * "create from template" as one undo step, apply brand, save as template. Loaded lazily.
 */
import {
  getAssetBlob,
  getAssetMeta,
  hasAsset,
  ingestFile,
  listAssetIds,
  PROXY_MAX_SIDE,
  registerAsset,
  releaseAssets,
} from '@/core/assets';
import { newId } from '@/core/ids';
import { activeArtboard, editor } from '@/core/store';
import type { AssetMeta, Id } from '@/core/types';
import { renderPreview } from '@/export/export';
import { canvasToBlob, disposeCanvas } from '@/export/render';
import { t } from '@/i18n';
import { decodeImage } from '@/workers/decodeClient';
import { applyBrandToDoc } from '@/templates/applyBrand';
import {
  resolveBrandTheme,
  sanitizeBrandKit,
  type BrandKit,
  type BrandLogo,
  type BrandTheme,
} from '@/templates/brand';
import { ROLE } from '@/templates/builder';
import { getBuiltinTemplate } from '@/templates/builtins';
import { chooseTarget, runTemplate, templateName, type TargetSize } from '@/templates/engine';
import { EMPTY_CONTENT, type BuildResult, type TemplateContent, type TemplateSpec } from '@/templates/types';
import {
  captureArtboard,
  requiredAssetIds,
  userTemplateSpec,
  type SlotChoice,
  type UserTemplateRecord,
} from '@/templates/user/model';
import { IdbTemplateStore, type UserTemplateStore } from '@/templates/user/storage';
import { readStoredKit, writeStoredKit } from './brand/kit';
import { readLogoBlob, writeLogoBlob } from './brand/logoStore';

/* ---------- Brand kit ---------- */

export function loadBrandKit(): BrandKit {
  return sanitizeBrandKit(readStoredKit());
}

let logoCache: { stamp: number; blob: Blob } | null = null;

/** Save the kit (and its logo blob when given; null removes it). Marks the kit as enabled. */
export async function saveBrandKit(kit: BrandKit, logo?: Blob | null): Promise<boolean> {
  if (logo !== undefined) {
    await writeLogoBlob(logo);
    logoCache = logo && kit.logo ? { stamp: kit.logo.stamp, blob: logo } : null;
  }
  return writeStoredKit({ ...sanitizeBrandKit(kit), enabled: true });
}

export async function loadLogoBlob(kit: BrandKit): Promise<Blob | null> {
  if (!kit.logo) return null;
  if (logoCache?.stamp === kit.logo.stamp) return logoCache.blob;
  const blob = await readLogoBlob();
  if (blob) logoCache = { stamp: kit.logo.stamp, blob };
  return blob;
}

/** Read the size of an image file (for the logo metadata). */
export async function describeLogo(file: File): Promise<BrandLogo> {
  const { bitmap, width, height } = await decodeImage(file, 'proxy', 64);
  bitmap.close();
  return {
    name: file.name,
    mime: file.type || 'image/png',
    width,
    height,
    bytes: file.size,
    stamp: Date.now(),
  };
}

/** Logo as a runtime-only asset (previews, batch): never stored in the project. */
function previewLogo(logo: BrandLogo, blob: Blob): AssetMeta {
  const meta: AssetMeta = {
    id: `brandlogo-${logo.stamp}`,
    name: logo.name,
    mime: logo.mime,
    width: logo.width,
    height: logo.height,
    bytes: logo.bytes,
  };
  if (!hasAsset(meta.id)) registerAsset(meta, blob);
  return meta;
}

/** Logo stored in the current project (when it becomes part of the document). Reused if already there. */
async function projectLogo(logo: BrandLogo, blob: Blob): Promise<AssetMeta> {
  const name = `brand-logo-${logo.stamp}`;
  const existing = Object.values(editor().doc.assets).find((a) => a.name === name && hasAsset(a.id));
  if (existing) return existing;
  return ingestFile(new Blob([blob], { type: logo.mime }), name);
}

/** The brand theme with its logo registered as an asset. `persist` stores the logo in the current project. */
export async function loadTheme(opts: { persist: boolean; kit?: BrandKit }): Promise<BrandTheme> {
  const kit = opts.kit ?? loadBrandKit();
  let logo: AssetMeta | null = null;
  if (kit.logo) {
    try {
      const blob = await loadLogoBlob(kit);
      if (blob) logo = opts.persist ? await projectLogo(kit.logo, blob) : previewLogo(kit.logo, blob);
    } catch {
      logo = null;
    }
  }
  return resolveBrandTheme(kit, { logo, handle: editor().doc.settings.handle });
}

/* ---------- Temporary assets (previews, batch) ---------- */

/** Photos decoded for previews and batch runs only: registered in the runtime, never persisted. */
export class TempAssets {
  private ids = new Set<Id>();

  async add(file: Blob, name: string): Promise<AssetMeta> {
    const { bitmap, width, height } = await decodeImage(file, 'proxy', PROXY_MAX_SIDE);
    const meta: AssetMeta = {
      id: newId('tmp'),
      name,
      mime: file.type || 'image/png',
      width,
      height,
      bytes: file.size,
    };
    registerAsset(meta, file, bitmap);
    this.ids.add(meta.id);
    return meta;
  }

  has(id: Id): boolean {
    return this.ids.has(id);
  }

  /** Close bitmaps and forget the given temporary assets (all when omitted). */
  release(ids?: Id[]): void {
    const drop = new Set(ids ?? [...this.ids]);
    if (!drop.size) return;
    releaseAssets(new Set(listAssetIds().filter((id) => !drop.has(id))));
    for (const id of drop) this.ids.delete(id);
  }
}

/* ---------- User templates ---------- */

export const templateStore: UserTemplateStore = new IdbTemplateStore();

/** Spec for a stored template with its design images registered (persisted into the project or runtime-only). */
export async function userSpec(rec: UserTemplateRecord, persist: boolean): Promise<TemplateSpec> {
  const map: Record<Id, AssetMeta> = {};
  for (const a of rec.assets) {
    try {
      if (persist) map[a.meta.id] = await ingestFile(a.blob, a.meta.name);
      else {
        const meta = { ...a.meta, id: `utpl-${rec.id}-${a.meta.id}` };
        if (!hasAsset(meta.id)) registerAsset(meta, a.blob);
        map[a.meta.id] = meta;
      }
    } catch {
      /* a broken image is left out of the design */
    }
  }
  return userTemplateSpec(rec, map);
}

export async function saveCurrentAsTemplate(name: string, slots: SlotChoice[]): Promise<UserTemplateRecord> {
  const s = editor();
  const ab = activeArtboard(s);
  const rec = captureArtboard(s.doc, ab.id, { name, slots });
  const assets = requiredAssetIds(s.doc, ab.id, rec.slots).flatMap((id) => {
    const blob = getAssetBlob(id);
    const meta = s.doc.assets[id] ?? getAssetMeta(id);
    return blob && meta ? [{ meta, blob }] : [];
  });
  let thumbnail: Blob | null;
  try {
    const canvas = await renderPreview(s.doc, ab.id, 360);
    try {
      thumbnail = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    } finally {
      disposeCanvas(canvas);
    }
  } catch {
    thumbnail = null;
  }
  const full: UserTemplateRecord = { ...rec, assets, thumbnail };
  await templateStore.put(full);
  return full;
}

/* ---------- Creating designs in the editor ---------- */

/** Move temporary photo assets of the content into the project (stored with it), returning new content. */
async function persistPhotos(content: TemplateContent, temp: TempAssets | null): Promise<TemplateContent> {
  const photos: Record<string, AssetMeta> = {};
  for (const [key, meta] of Object.entries(content.photos)) {
    if (temp?.has(meta.id)) {
      const blob = getAssetBlob(meta.id);
      if (!blob) continue;
      photos[key] = await ingestFile(blob, meta.name);
    } else photos[key] = meta;
  }
  return { ...content, photos };
}

export interface CreateOptions {
  /** Build on a new artboard of this size when the active one differs (gallery format switch). */
  size?: TargetSize | null;
  temp?: TempAssets | null;
}

/**
 * Build a template into the current document as ONE undo step (YouTube cut-out runs after it as the
 * background removal step). Returns the build result.
 */
export async function createFromTemplate(
  spec: TemplateSpec,
  content: TemplateContent,
  opts: CreateOptions = {},
): Promise<BuildResult> {
  const [theme, filled] = await Promise.all([
    loadTheme({ persist: true }),
    persistPhotos(content, opts.temp ?? null),
  ]);
  const s = editor();
  const placed: TemplateSpec =
    opts.size && !spec.size && !spec.preferredFormat
      ? {
          ...spec,
          size: { width: opts.size.width ?? 0, height: opts.size.height ?? 0, formatId: opts.size.formatId },
        }
      : spec;
  let result: BuildResult = { artboardIds: [] };
  s.apply(t('templates.history.apply', { name: templateName(spec) }), (d) => {
    const target = chooseTarget(d, s.activeArtboardId, placed);
    result = runTemplate(d, target, spec, { theme, content: filled });
  });
  const first = result.artboardIds[0];
  if (first) {
    editor().setActiveArtboard(first);
    editor().select([]);
  }
  if (result.cutoutLayerId) void cutout(result.cutoutLayerId);
  else editor().toast(t('templates.gallery.created'), 'success');
  return result;
}

async function cutout(layerId: Id): Promise<void> {
  editor().toast(t('templates.gallery.cutoutRunning'), 'info');
  let ok: boolean;
  try {
    const { removeImageBackground } = await import('@/features/bgremove/api');
    ok = await removeImageBackground(layerId);
  } catch {
    ok = false;
  }
  editor().toast(
    t(ok ? 'templates.gallery.created' : 'templates.gallery.cutoutFailed'),
    ok ? 'success' : 'info',
  );
}

/** Restyle the current post with the brand kit (one undo step). */
export async function applyBrandToCurrentPost(kit?: BrandKit): Promise<void> {
  const needsLogo = Object.values(editor().doc.layers).some((l) => l.role === ROLE.logo);
  const k = kit ?? loadBrandKit();
  const theme = needsLogo
    ? await loadTheme({ persist: true, kit: k })
    : resolveBrandTheme(k, { handle: editor().doc.settings.handle });
  editor().apply(t('templates.history.applyBrand'), (d) => {
    applyBrandToDoc(d, theme);
  });
  editor().toast(t('templates.brand.applied'), 'success');
}

/** Synchronous build for the plugin registry's TemplateDef (default copy, brand without logo). */
export function buildBuiltinSync(id: string, d: Parameters<typeof runTemplate>[0], artboardId: Id): void {
  const spec = getBuiltinTemplate(id);
  if (!spec) return;
  const theme = resolveBrandTheme(loadBrandKit(), { handle: d.settings.handle });
  runTemplate(d, artboardId, spec, { theme, content: EMPTY_CONTENT });
}
