/** UI level document commands shared by the top bar, the artboard strip, the layers panel and shortcuts. */
import { createArtboard, createStickerLayer, getArtboard } from '@/core/doc';
import { getFormat, type FormatPreset } from '@/core/formats';
import {
  addArtboard,
  addLayer,
  duplicateArtboard,
  duplicateLayers,
  groupLayers,
  removeArtboard,
  removeLayers,
  resizeArtboard,
  ungroup,
} from '@/core/ops';
import { activeArtboard, editor } from '@/core/store';
import type { Id } from '@/core/types';
import { t } from '@/i18n';

export function renameDocument(name: string): void {
  const v = name.trim() || t('app.untitled');
  editor().apply(t('ui.cmd.renameProject'), (d) => {
    d.name = v;
  });
}

export function setHandle(handle: string): void {
  editor().apply(
    t('ui.cmd.handle'),
    (d) => {
      d.settings.handle = handle;
    },
    { mergeKey: 'doc:handle' },
  );
}

/** Change the active artboard format, scaling content to fit. */
export function resizeActiveArtboard(width: number, height: number, formatId = 'custom'): void {
  const ab = activeArtboard();
  const w = Math.round(Math.max(16, Math.min(8192, width)));
  const h = Math.round(Math.max(16, Math.min(8192, height)));
  if (ab.width === w && ab.height === h && ab.formatId === formatId) return;
  editor().apply(t('ui.cmd.resizeArtboard'), (d) => resizeArtboard(d, ab.id, w, h, formatId, true));
}

/** Duplicate the active artboard into another size, linked, and select it. */
export function addSizeFromActive(
  format: FormatPreset | { id: 'custom'; width: number; height: number },
): void {
  const ab = activeArtboard();
  let newId: Id | null = null;
  editor().apply(t('ui.cmd.addSize'), (d) => {
    newId = duplicateArtboard(d, ab.id, {
      formatId: format.id,
      width: format.width,
      height: format.height,
      link: true,
    });
    const nb = d.artboards.find((a) => a.id === newId);
    if (nb) nb.name = 'labelKey' in format ? t(format.labelKey) : `${format.width} × ${format.height}`;
  });
  if (newId) editor().setActiveArtboard(newId);
}

/** New empty artboard with the same format as the active one, inserted after it. */
export function addArtboardSameFormat(): void {
  const s = editor();
  const ab = activeArtboard();
  const nb = createArtboard(ab.formatId, t('ui.strip.defaultName', { n: s.doc.artboards.length + 1 }), {
    width: ab.width,
    height: ab.height,
  });
  const i = s.doc.artboards.findIndex((a) => a.id === ab.id);
  s.apply(t('ui.cmd.addArtboard'), (d) => addArtboard(d, nb, i + 1));
  editor().setActiveArtboard(nb.id);
}

export function duplicateArtboardById(id: Id): void {
  let newId: Id | null = null;
  editor().apply(t('ui.cmd.duplicateArtboard'), (d) => {
    newId = duplicateArtboard(d, id, { link: false });
  });
  if (newId) editor().setActiveArtboard(newId);
}

export function deleteArtboardById(id: Id): void {
  const s = editor();
  if (s.doc.artboards.length <= 1) return;
  const i = s.doc.artboards.findIndex((a) => a.id === id);
  const next = s.doc.artboards[i + 1] ?? s.doc.artboards[i - 1];
  if (s.activeArtboardId === id && next) s.setActiveArtboard(next.id);
  s.apply(t('ui.cmd.deleteArtboard'), (d) => removeArtboard(d, id));
}

export function renameArtboard(id: Id, name: string): void {
  editor().apply(t('ui.cmd.renameArtboard'), (d) => {
    const ab = d.artboards.find((a) => a.id === id);
    if (ab && name.trim()) ab.name = name.trim();
  });
}

export function moveArtboard(id: Id, to: number): void {
  editor().apply(t('ui.cmd.moveArtboard'), (d) => {
    const i = d.artboards.findIndex((a) => a.id === id);
    if (i < 0) return;
    const [ab] = d.artboards.splice(i, 1);
    d.artboards.splice(Math.max(0, Math.min(d.artboards.length, to)), 0, ab!);
  });
}

export function switchArtboard(delta: number): boolean {
  const s = editor();
  const list = s.doc.artboards;
  const i = list.findIndex((a) => a.id === s.activeArtboardId);
  const next = list[i + delta];
  if (!next) return false;
  s.setActiveArtboard(next.id);
  return true;
}

/* ---------- Layers ---------- */

export function groupSelection(): void {
  const s = editor();
  if (s.selection.length < 2) return;
  let gid: Id | null = null;
  s.apply(t('ui.cmd.group'), (d) => {
    gid = groupLayers(d, s.selection);
  });
  if (gid) editor().select([gid]);
  else editor().toast(t('ui.layers.groupNeedsSameParent'), 'info');
}

export function ungroupSelection(): void {
  const s = editor();
  const groups = s.selection.filter((id) => s.doc.layers[id]?.type === 'group');
  if (!groups.length) return;
  const kids: Id[] = [];
  s.apply(t('ui.cmd.ungroup'), (d) => {
    for (const g of groups) kids.push(...ungroup(d, g));
  });
  editor().select(kids);
}

export function duplicateSelection(): void {
  const s = editor();
  if (!s.selection.length) return;
  let ids: Id[] = [];
  s.apply(t('ui.cmd.duplicate'), (d) => {
    ids = duplicateLayers(d, s.selection, { offset: { x: 24, y: 24 } });
  });
  editor().select(ids);
}

export function deleteSelection(): void {
  const s = editor();
  if (!s.selection.length) return;
  s.apply(t('ui.cmd.delete'), (d) => removeLayers(d, s.selection));
  editor().select([]);
}

/** Add a sticker layer centered on the active artboard and select it. */
export function insertSticker(iconId: string): void {
  const s = editor();
  const ab = getArtboard(s.doc, s.activeArtboardId) ?? s.doc.artboards[0]!;
  const size = Math.round(Math.min(ab.width, ab.height) * 0.18);
  const layer = createStickerLayer(ab.id, iconId, {
    x: Math.round((ab.width - size) / 2),
    y: Math.round((ab.height - size) / 2),
    width: size,
    height: size,
  });
  s.apply(t('ui.cmd.addSticker'), (d) => addLayer(d, layer));
  editor().select([layer.id]);
}

export function formatLabel(formatId: string): string {
  const f = getFormat(formatId);
  return f ? t(f.labelKey) : t('formats.custom');
}
