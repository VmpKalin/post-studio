/** Live preview of a scratch document drawn by the real renderer (fonts and images re-render when ready). */
import { useEffect, useRef } from 'react';
import { onAssetsChanged } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument } from '@/core/types';
import { renderArtboard } from '@/render';

interface Props {
  doc: PostDocument | null;
  artboardId?: Id;
  /** Box in CSS px the preview fits into. */
  maxWidth: number;
  maxHeight: number;
  label?: string;
  className?: string;
}

export function ScratchPreview({ doc, artboardId, maxWidth, maxHeight, label, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ab = doc ? (getArtboard(doc, artboardId ?? doc.artboards[0]?.id) ?? null) : null;
  const scale = ab ? Math.min(maxWidth / ab.width, maxHeight / ab.height) : 1;
  const cssW = ab ? Math.max(1, Math.round(ab.width * scale)) : maxWidth;
  const cssH = ab ? Math.max(1, Math.round(ab.height * scale)) : maxHeight;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !doc || !ab) return;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    let frame = 0;
    let alive = true;
    const draw = () => {
      frame = 0;
      if (!alive) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      try {
        renderArtboard(ctx, doc, ab.id, {
          scale: (cssW * dpr) / ab.width,
          quality: 'proxy',
          onAsyncReady: schedule,
        });
      } catch {
        /* a preview must never break the dialog */
      }
    };
    const schedule = () => {
      if (!frame && alive) frame = requestAnimationFrame(draw);
    };
    draw();
    const off = onAssetsChanged(schedule);
    return () => {
      alive = false;
      off();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [doc, ab, cssW, cssH]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: cssW, height: cssH }}
      role="img"
      aria-label={label}
    />
  );
}
