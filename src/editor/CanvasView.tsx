import { useEffect, useRef } from 'react';
import { activeArtboard, useEditor } from '@/core/store';
import { onAssetsChanged } from '@/core/assets';
import { renderArtboard } from '@/render';

/** Placeholder canvas view. Owned by the canvas + tools module. */
export function CanvasView() {
  const ref = useRef<HTMLCanvasElement>(null);
  const doc = useEditor((s) => s.doc);
  const abId = useEditor((s) => s.activeArtboardId);
  const tick = useEditor((s) => s.renderTick);
  useEffect(() => onAssetsChanged(() => useEditor.getState().bumpRender()), []);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ab = activeArtboard();
    const scale = Math.min(c.clientWidth / ab.width, c.clientHeight / ab.height) * 0.9;
    c.width = c.clientWidth * devicePixelRatio;
    c.height = c.clientHeight * devicePixelRatio;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.translate(
      ((c.clientWidth - ab.width * scale) / 2) * devicePixelRatio,
      ((c.clientHeight - ab.height * scale) / 2) * devicePixelRatio,
    );
    renderArtboard(ctx, doc, abId, { scale: scale * devicePixelRatio, quality: 'proxy' });
  }, [doc, abId, tick]);
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} />;
}
