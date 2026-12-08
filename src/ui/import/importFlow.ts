/**
 * Import flow: files (picker, drop, paste) -> decode + store (core/assets) -> one undoable
 * "Додати фото" command that registers the assets and places image layers.
 */
import { AssetError, ingestFiles, looksLikeImageFile } from '@/core/assets';
import { createArtboard, createImageLayer, getArtboard } from '@/core/doc';
import { addArtboard, addLayer } from '@/core/ops';
import { activeArtboard, useEditor } from '@/core/store';
import type { AssetMeta, Id } from '@/core/types';
import { t } from '@/i18n';
import { nextArtboardName, planImport } from './placement';
import { useImportProgress } from './progress';

export const IMAGE_ACCEPT = 'image/*,.heic,.heif,.avif';

const PROJECT_EXT = '.poststudio';
const isProjectFileName = (f: File) => f.name.toLowerCase().endsWith(PROJECT_EXT);

function errorText(err: AssetError): string {
  const name = err.fileName;
  switch (err.code) {
    case 'not-image':
      return t('io.errors.notImage', { name });
    case 'heic-unsupported':
      return t('io.errors.heicUnsupported', { name });
    case 'too-large':
      return t('io.errors.tooLarge', { name });
    case 'too-many-pixels':
      return t('io.errors.tooManyPixels', { name });
    case 'unsupported':
      return t('io.errors.unsupported', { name });
    default:
      return t('io.errors.decodeFailed', { name });
  }
}

/** Place ingested assets into the document as one undoable command. Returns the new layer ids. */
export function placeAssets(metas: AssetMeta[]): Id[] {
  if (!metas.length) return [];
  const store = useEditor.getState();
  const ab = activeArtboard(store);
  const activeEmpty = ab.children.length === 0;
  const plan = planImport(metas, ab, activeEmpty);
  const placed: { artboardId: Id; layerId: Id }[] = [];

  store.apply(t('io.import.command'), (d) => {
    for (const m of metas) d.assets[m.id] = m;
    const active = getArtboard(d, ab.id);
    if (!active) return;
    let insertAt = d.artboards.findIndex((a) => a.id === ab.id) + 1;
    plan.forEach((slot, i) => {
      const meta = metas[i]!;
      let artboardId = ab.id;
      if (slot.target === 'new') {
        const nb = createArtboard(active.formatId, nextArtboardName(active.name, d.artboards.length + 1), {
          width: active.width,
          height: active.height,
        });
        nb.background = JSON.parse(JSON.stringify(active.background)) as typeof nb.background;
        addArtboard(d, nb, insertAt++);
        artboardId = nb.id;
      }
      const layer = createImageLayer(artboardId, meta.id, slot.rect, meta.name);
      addLayer(d, layer);
      placed.push({ artboardId, layerId: layer.id });
    });
  });

  const first = placed[0];
  if (first) {
    const s = useEditor.getState();
    s.setActiveArtboard(first.artboardId);
    s.select(placed.filter((p) => p.artboardId === first.artboardId).map((p) => p.layerId));
    s.setTool('select');
  }
  return placed.map((p) => p.layerId);
}

let busy = false;

/** Import any mix of files: images are placed, a `.poststudio` file opens as a new project. */
export async function importFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  const toast = useEditor.getState().toast;
  const projectFile = files.find(isProjectFileName);
  if (projectFile) {
    await importProject(projectFile);
    return;
  }
  const candidates = files.filter((f) => looksLikeImageFile(f) || !f.type);
  if (!candidates.length) {
    toast(
      files.length === 1 ? t('io.errors.notImage', { name: files[0]!.name }) : t('io.errors.noImages'),
      'error',
    );
    return;
  }
  const skipped = files.length - candidates.length;
  if (busy) {
    toast(t('io.import.busy'), 'info');
    return;
  }
  busy = true;
  const errors: AssetError[] = [];
  const total = candidates.length;
  // Show the indicator only for batches or slow files.
  const showTimer = setTimeout(() => useImportProgress.setState({ active: true }), total > 1 ? 0 : 400);
  try {
    const metas = await ingestFiles(candidates, {
      onProgress: (done) => useImportProgress.setState({ done, total }),
      onError: (e) => errors.push(e),
    });
    placeAssets(metas);
    const failed = errors.length + skipped;
    if (failed === 1 && errors[0]) toast(errorText(errors[0]), 'error');
    else if (failed > 0) {
      toast(
        t('io.errors.someFailed', { count: failed, reason: errors[0] ? errorText(errors[0]) : '' }).trim(),
        'error',
      );
    }
  } finally {
    clearTimeout(showTimer);
    useImportProgress.setState({ active: false, done: 0, total: 0 });
    busy = false;
  }
}

/** Open a `.poststudio` file as a new project. */
export async function importProject(file: File): Promise<void> {
  const toast = useEditor.getState().toast;
  try {
    const [{ importProjectFile }, { ArchiveError }] = await Promise.all([
      import('@/persistence/projects'),
      import('@/persistence/archive'),
    ]);
    try {
      const res = await importProjectFile(file);
      if (res.missingAssets > 0)
        toast(t('io.projects.importedMissing', { count: res.missingAssets }), 'info');
      else toast(t('io.projects.imported'), 'success');
    } catch (err) {
      if (err instanceof ArchiveError) {
        toast(
          err.code === 'newer-version'
            ? t('io.errors.archiveNewer')
            : t('io.errors.archiveInvalid', { name: file.name }),
          'error',
        );
      } else throw err;
    }
  } catch (err) {
    console.warn('[import]', err);
    toast(t('io.errors.archiveFailed'), 'error');
  }
}

/* ---------- File picker ---------- */

let input: HTMLInputElement | null = null;

/** Open the system file picker for photos (works from a click or a keyboard shortcut). */
export function openFilePicker(accept = IMAGE_ACCEPT): void {
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.className = 'ps-visually-hidden';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    input.addEventListener('change', () => {
      const files = [...(input!.files ?? [])];
      input!.value = '';
      void importFiles(files);
    });
    document.body.appendChild(input);
  }
  input.accept = accept;
  input.click();
}

/** Image files from a DataTransfer (drop or paste). */
export function filesFromTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = [...dt.files];
  if (files.length) return files;
  const out: File[] = [];
  for (const item of dt.items ?? []) {
    if (item.kind === 'file') {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  return out;
}
