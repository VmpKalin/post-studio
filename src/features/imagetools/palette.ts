/** Palette from an image (cached per asset and crop) and the commands that apply palette colors. */
import { getArtboard } from '@/core/doc';
import { updateLayer } from '@/core/ops';
import { editor } from '@/core/store';
import type { Fill, Id, ImageLayer, Layer, PostDocument, Rect } from '@/core/types';
import { t } from '@/i18n';
import { extractPalette, type GradientSuggestion } from '@/smart/color';
import { assetPixels } from './pixels';

const cache = new Map<string, Promise<string[]>>();

/** Five dominant colors of the visible part of an image, largest share first. */
export function paletteFor(assetId: Id, crop: Rect): Promise<string[]> {
  const key = `${assetId}:${[crop.x, crop.y, crop.width, crop.height].map((v) => v.toFixed(3)).join(',')}`;
  let p = cache.get(key);
  if (!p) {
    p = assetPixels(assetId, crop, 160).then((px) => extractPalette(px, 5).map((c) => c.color));
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** True when the layer and all its ancestor groups are visible. */
export function isShown(doc: PostDocument, l: Layer): boolean {
  let cur: Layer | undefined = l;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parentId ? doc.layers[cur.parentId] : undefined;
  }
  return true;
}

/** The artboard's main image: the largest visible image layer. */
export function mainImage(doc: PostDocument, artboardId: Id): ImageLayer | null {
  let best: ImageLayer | null = null;
  let bestArea = 0;
  for (const l of Object.values(doc.layers)) {
    if (l.type !== 'image' || l.artboardId !== artboardId || !isShown(doc, l)) continue;
    const area = Math.abs(l.transform.width * l.transform.height);
    if (area > bestArea) {
      best = l;
      bestArea = area;
    }
  }
  return best;
}

/** Image to take a palette from: the given image layer, else the artboard's main image, else a blurred-image background. */
export function paletteSource(
  doc: PostDocument,
  artboardId: Id,
  layerId?: Id | null,
): { assetId: Id; crop: Rect } | null {
  const l = layerId ? doc.layers[layerId] : null;
  const img = l?.type === 'image' ? l : mainImage(doc, artboardId);
  if (img) return { assetId: img.assetId, crop: img.crop };
  const bg = getArtboard(doc, artboardId)?.background;
  if (bg?.type === 'image-blur') return { assetId: bg.assetId, crop: { x: 0, y: 0, width: 1, height: 1 } };
  return null;
}

export function gradientFill(g: GradientSuggestion): Fill {
  return {
    type: 'linear',
    angle: g.angle,
    stops: [
      { offset: 0, color: g.from },
      { offset: 1, color: g.to },
    ],
  };
}

export function setArtboardBackground(artboardId: Id, fill: Fill): void {
  editor().apply(t('imagetools.palette.bgCommand'), (d) => {
    const ab = d.artboards.find((a) => a.id === artboardId);
    if (ab) ab.background = fill;
  });
}

export function setTextColor(layerId: Id, color: string): void {
  editor().apply(t('imagetools.palette.textCommand'), (d) => {
    if (d.layers[layerId]?.type === 'text') updateLayer(d, layerId, { color });
  });
}
