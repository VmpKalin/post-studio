/** Contrast check of every text layer of an artboard against the pixels rendered below it. */
import { boundsOf, flattenArtboard, getArtboard } from '@/core/doc';
import { updateLayer } from '@/core/ops';
import { editor } from '@/core/store';
import type { Id, PostDocument, TextLayer } from '@/core/types';
import { t } from '@/i18n';
import { contrastRatio, parseColor } from '@/smart/color';
import {
  chooseFixColor,
  displayedTextPx,
  isLargeText,
  measureContrast,
  parseRgba,
  requiredContrast,
  sampleLuminances,
  type FixChoice,
} from '@/smart/contrast';
import { isShown } from './palette';
import { pixelsIn, renderArtboardPixels } from './pixels';

export interface ContrastRow {
  layerId: Id;
  name: string;
  color: string;
  ratio: number;
  required: number;
  large: boolean;
  pass: boolean;
  fix: FixChoice;
}

/** Visible, non-empty text layers of an artboard, bottom to top. */
export function textLayersOf(doc: PostDocument, artboardId: Id): TextLayer[] {
  return flattenArtboard(doc, artboardId)
    .map((id) => doc.layers[id])
    .filter((l): l is TextLayer => l?.type === 'text' && isShown(doc, l) && l.opacity > 0 && !!l.text.trim());
}

/**
 * Render the artboard without its text layers once, then measure each text box. Outlines of at least
 * 2 px count as a backdrop (the better of background and outline contrast is used).
 */
export async function checkArtboardContrast(
  doc: PostDocument,
  artboardId: Id,
  palette: string[],
): Promise<ContrastRow[]> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) return [];
  const texts = textLayersOf(doc, artboardId);
  if (!texts.length) return [];
  const art = await renderArtboardPixels(doc, artboardId, 640, new Set(texts.map((l) => l.id)));
  const rows: ContrastRow[] = [];
  for (const l of texts) {
    const data = pixelsIn(art, boundsOf(l.transform));
    if (!data) continue;
    const pill = l.pill.enabled ? parseRgba(l.pill.color) : null;
    const lums = sampleLuminances(data, 3000, pill);
    const rgb = parseColor(l.color) ?? [0, 0, 0];
    let ratio = measureContrast(rgb, lums).ratio;
    if (l.outline.enabled && l.outline.width >= 2) {
      const o = parseColor(l.outline.color);
      if (o) ratio = Math.max(ratio, contrastRatio(rgb, o));
    }
    const large = isLargeText(displayedTextPx(l.fontSize, ab.width), l.fontWeight);
    const required = requiredContrast(large);
    rows.push({
      layerId: l.id,
      name: l.name || l.text.slice(0, 24),
      color: l.color,
      ratio,
      required,
      large,
      pass: ratio >= required,
      fix: chooseFixColor(lums, palette, required),
    });
  }
  return rows;
}

/** One-click fix: the chosen color (and a pill when a color alone cannot reach the target). */
export function applyContrastFix(row: ContrastRow): void {
  editor().apply(t('imagetools.contrast.fixCommand'), (d) => {
    const l = d.layers[row.layerId];
    if (l?.type !== 'text') return;
    updateLayer(d, row.layerId, { color: row.fix.color });
    if (row.fix.pill)
      updateLayer(d, row.layerId, { pill: { ...l.pill, enabled: true, color: row.fix.pill } });
  });
}

/** Fix every failing row as one undo step. */
export function applyAllFixes(rows: ContrastRow[]): void {
  const failing = rows.filter((r) => !r.pass);
  if (!failing.length) return;
  editor().apply(t('imagetools.contrast.fixAllCommand'), (d) => {
    for (const row of failing) {
      const l = d.layers[row.layerId];
      if (l?.type !== 'text') continue;
      updateLayer(d, row.layerId, { color: row.fix.color });
      if (row.fix.pill)
        updateLayer(d, row.layerId, { pill: { ...l.pill, enabled: true, color: row.fix.pill } });
    }
  });
}
