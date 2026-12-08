import { t } from '@/i18n';
/**
 * Turn a layout candidate into normal, editable image layers on an artboard.
 */
import type { Draft } from 'immer';
import { coverCrop, createImageLayer, getArtboard } from '@/core/doc';
import { addLayer, removeLayers } from '@/core/ops';
import type { Fill, Id, ImageLayer, PostDocument } from '@/core/types';
import type { LayoutCandidate, PhotoInfo } from '@/plugins/registry';

export const COLLAGE_ROLE = 'collage-cell';

export interface CollageStyle {
  cornerRadius: number;
  background: Fill;
  /** Polaroid style frame: white border + soft shadow. */
  polaroid: boolean;
}

export const DEFAULT_COLLAGE_STYLE: CollageStyle = {
  cornerRadius: 0,
  background: { type: 'solid', color: '#ffffff' },
  polaroid: false,
};

/** Normalized crop that keeps the photo's focus (or center) visible in a cell. */
export function cellCrop(p: PhotoInfo, cellW: number, cellH: number) {
  const focus = p.focus ? { x: p.focus.x + p.focus.width / 2, y: p.focus.y + p.focus.height / 2 } : undefined;
  return coverCrop(p.width, p.height, cellW, cellH, focus);
}

/**
 * Replace existing collage cells on the artboard with the candidate's cells.
 * Non-collage layers (titles, stickers) are kept on top.
 */
export function applyCollage(
  d: Draft<PostDocument>,
  artboardId: Id,
  candidate: LayoutCandidate,
  photos: PhotoInfo[],
  style: CollageStyle,
): Id[] {
  const ab = getArtboard(d as PostDocument, artboardId);
  if (!ab) return [];
  // Replace the previous collage and plain copies of the same photos (an imported photo becomes a cell).
  const used = new Set(photos.map((p) => p.assetId));
  const old = ab.children.filter((id) => {
    const l = d.layers[id];
    if (!l) return false;
    if (l.role === COLLAGE_ROLE) return true;
    return l.type === 'image' && !l.role && !l.locked && used.has(l.assetId);
  });
  removeLayers(d, old);
  ab.background = style.background as Draft<Fill>;
  const polaroid = style.polaroid || candidate.generatorId === 'polaroid';
  const ids: Id[] = [];
  candidate.cells.forEach((cell, i) => {
    const p = photos[cell.photo]!;
    const layer: ImageLayer = createImageLayer(
      artboardId,
      p.assetId,
      cell.rect,
      t('names.photoN', { n: cell.photo + 1 }),
    );
    layer.role = COLLAGE_ROLE;
    layer.crop = polaroid
      ? { x: 0, y: 0, width: 1, height: 1 }
      : cellCrop(p, cell.rect.width, cell.rect.height);
    layer.transform.rotation = cell.rotation ?? 0;
    layer.cornerRadius = polaroid ? 2 : style.cornerRadius;
    if (polaroid) {
      layer.stroke = {
        enabled: true,
        color: '#ffffff',
        width: Math.max(8, Math.round(Math.min(cell.rect.width, cell.rect.height) * 0.04)),
      };
      layer.shadow = { enabled: true, color: 'rgba(0,0,0,0.28)', blur: 30, offsetX: 0, offsetY: 10 };
    }
    // Insert collage cells at the bottom, in cell order, below any existing non-collage layers.
    addLayer(d, layer, { index: i });
    ids.push(layer.id);
  });
  return ids;
}
