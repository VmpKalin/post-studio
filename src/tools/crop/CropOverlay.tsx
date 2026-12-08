import { Check, RotateCcw, X } from 'lucide-react';
import { CROP_ASPECTS } from '@/core/formats';
import { useT } from '@/i18n';
import type { ToolContext } from '@/plugins/registry';
import { CanvasPortal } from '@/editor/CanvasPortal';
import { RESIZE_HANDLES, handleLocal, showSideHandles, rectToTransform, centerOf } from '@/editor/geometry';
import { applyCrop, assetUrl, cancelCrop, resetCrop, setAspect, useCrop } from './state';
import '../shared/options.css';

const HANDLE_PX = 10;

/** Aspect presets + apply / cancel. Used as the tool's OptionsPanel and as a floating bar on the canvas. */
export function CropPanel({ floating = false }: { floating?: boolean }) {
  const t = useT();
  const sess = useCrop((s) => s.session);
  if (!sess) {
    return (
      <div className={floating ? 'ps-cv-floatbar ps-cv-floatbar--hint' : 'ps-label'}>
        {t('editor.crop.hint')}
      </div>
    );
  }
  const buttons = (
    <>
      <button
        type="button"
        className="ps-btn ps-btn--ghost ps-btn--icon"
        title={t('editor.crop.reset')}
        aria-label={t('editor.crop.reset')}
        onClick={resetCrop}
      >
        <RotateCcw size={16} />
      </button>
      <button
        type="button"
        className="ps-btn ps-btn--ghost ps-btn--icon"
        title={t('editor.crop.cancel')}
        aria-label={t('editor.crop.cancel')}
        onClick={() => cancelCrop()}
      >
        <X size={16} />
      </button>
      <button type="button" className="ps-btn ps-btn--primary" onClick={() => applyCrop()}>
        <Check size={16} />
        {t('editor.crop.apply')}
      </button>
    </>
  );
  const aspects = CROP_ASPECTS.map((a) => (
    <button
      key={a.id}
      type="button"
      className="ps-btn ps-cv-opt__choice"
      aria-pressed={sess.aspectId === a.id}
      onClick={() => setAspect(a.id)}
    >
      {t(a.labelKey)}
    </button>
  ));
  if (floating) {
    return (
      <div className="ps-cv-floatbar" role="toolbar" aria-label={t('tools.crop')}>
        <div className="ps-cv-floatbar__group">{aspects}</div>
        <span className="ps-cv-floatbar__sep" />
        <div className="ps-cv-floatbar__group">{buttons}</div>
      </div>
    );
  }
  return (
    <div className="ps-cv-opt">
      <div className="ps-cv-opt__field">
        <span className="ps-label">{t('editor.crop.aspect')}</span>
        <div className="ps-cv-opt__choices">{aspects}</div>
      </div>
      <div className="ps-row">{buttons}</div>
    </div>
  );
}

export function CropOptionsPanel() {
  return <CropPanel />;
}

export function CropOverlay({ zoom }: { ctx: ToolContext; zoom: number }) {
  const sess = useCrop((s) => s.session);
  const bar = (
    <CanvasPortal>
      <div className="ps-cv-floatbar-wrap">
        <CropPanel floating />
      </div>
    </CanvasPortal>
  );
  if (!sess) return bar;
  const { start, rects } = sess;
  const { frame, image } = rects;
  const c = centerOf(start);
  const url = assetUrl(sess.assetId);
  const clipId = `ps-crop-clip-${sess.layerId}`;
  const hs = HANDLE_PX / zoom;
  const ft = rectToTransform(frame);
  const sides = showSideHandles(ft, zoom);
  const fc = centerOf(frame);
  return (
    <>
      <g
        transform={`translate(${c.x} ${c.y}) rotate(${start.rotation}) scale(${start.flipX ? -1 : 1} ${start.flipY ? -1 : 1})`}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} />
          </clipPath>
        </defs>
        {url && (
          <>
            <image
              href={url}
              x={image.x}
              y={image.y}
              width={image.width}
              height={image.height}
              preserveAspectRatio="none"
              opacity={0.35}
            />
            <image
              href={url}
              x={image.x}
              y={image.y}
              width={image.width}
              height={image.height}
              preserveAspectRatio="none"
              clipPath={`url(#${clipId})`}
            />
          </>
        )}
        <rect
          className="ps-cv-ov__crop-image"
          x={image.x}
          y={image.y}
          width={image.width}
          height={image.height}
          vectorEffect="non-scaling-stroke"
        />
        <g className="ps-cv-ov__crop-grid">
          {[1, 2].map((i) => (
            <line
              key={`v${i}`}
              x1={frame.x + (frame.width * i) / 3}
              x2={frame.x + (frame.width * i) / 3}
              y1={frame.y}
              y2={frame.y + frame.height}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {[1, 2].map((i) => (
            <line
              key={`h${i}`}
              y1={frame.y + (frame.height * i) / 3}
              y2={frame.y + (frame.height * i) / 3}
              x1={frame.x}
              x2={frame.x + frame.width}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
        <rect
          className="ps-cv-ov__crop-frame"
          x={frame.x}
          y={frame.y}
          width={frame.width}
          height={frame.height}
          vectorEffect="non-scaling-stroke"
        />
        {RESIZE_HANDLES.filter((h) => sides || h.length === 2).map((h) => {
          const p = handleLocal(h, frame.width, frame.height);
          return (
            <rect
              key={h}
              className="ps-cv-ov__handle"
              x={fc.x + p.x - hs / 2}
              y={fc.y + p.y - hs / 2}
              width={hs}
              height={hs}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </g>
      {bar}
    </>
  );
}
