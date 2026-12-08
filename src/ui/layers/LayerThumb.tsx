import { createElement, useEffect, useRef } from 'react';
import {
  ArrowRight,
  Circle,
  Droplet,
  Folder,
  Grid2x2,
  Hash,
  Highlighter,
  Minus,
  RectangleHorizontal,
  Shapes,
  Spline,
  Square,
  SquareDashed,
  Type,
} from 'lucide-react';
import { getProxy } from '@/core/assets';
import { useEditor } from '@/core/store';
import type { Layer } from '@/core/types';

function iconFor(l: Layer) {
  switch (l.type) {
    case 'text':
      return Type;
    case 'group':
      return Folder;
    case 'sticker':
      return Shapes;
    case 'mask':
      return SquareDashed;
    case 'effect':
      return l.kind === 'blur' ? Droplet : l.kind === 'pixelate' ? Grid2x2 : RectangleHorizontal;
    case 'shape':
      switch (l.kind) {
        case 'ellipse':
          return Circle;
        case 'line':
          return Minus;
        case 'arrow':
          return ArrowRight;
        case 'path':
          return Spline;
        case 'highlighter':
          return Highlighter;
        case 'badge':
          return Hash;
        default:
          return Square;
      }
    default:
      return Square;
  }
}

/** Image layers get a tiny picture; other types an icon. */
export function LayerThumb({ layer }: { layer: Layer }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tick = useEditor((s) => s.renderTick);
  const assetId = layer.type === 'image' ? layer.assetId : null;
  const crop = layer.type === 'image' ? layer.crop : null;

  useEffect(() => {
    const c = ref.current;
    if (!c || !assetId || !crop) return;
    const bmp = getProxy(assetId);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const size = 48;
    c.width = size;
    c.height = size;
    ctx.clearRect(0, 0, size, size);
    if (!bmp) return;
    const sw = crop.width * bmp.width;
    const sh = crop.height * bmp.height;
    const s = Math.max(size / sw, size / sh);
    const dw = sw * s;
    const dh = sh * s;
    ctx.drawImage(
      bmp,
      crop.x * bmp.width,
      crop.y * bmp.height,
      sw,
      sh,
      (size - dw) / 2,
      (size - dh) / 2,
      dw,
      dh,
    );
  }, [assetId, crop, tick]);

  if (layer.type === 'image')
    return <canvas ref={ref} className="ps-ui-layers__thumb ps-ui-layers__thumb--img" aria-hidden="true" />;
  return (
    <span className="ps-ui-layers__thumb" aria-hidden="true">
      {createElement(iconFor(layer), { size: 14 })}
    </span>
  );
}
