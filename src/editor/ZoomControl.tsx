import { Maximize, Minus, Plus } from 'lucide-react';
import { formatKeys } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { fitToScreen, zoomStep, zoomTo } from './viewport';

/** Floating zoom widget (bottom-right of the canvas): -, %, +, fit. */
export function ZoomControl() {
  const t = useT();
  const zoom = useEditor((s) => s.viewport.zoom);
  const pct = Math.round(zoom * 100);
  return (
    <div className="ps-cv-zoom" data-cv-ui="" role="toolbar" aria-label={t('editor.zoom.label')}>
      <button
        type="button"
        className="ps-cv-zoom__btn"
        onClick={() => zoomStep(-1)}
        title={`${t('editor.zoom.out')} (${formatKeys('mod+-')})`}
        aria-label={t('editor.zoom.out')}
      >
        <Minus size={14} />
      </button>
      <button
        type="button"
        className="ps-cv-zoom__pct"
        onClick={() => zoomTo(1)}
        title={`${t('editor.zoom.actual')} (${formatKeys('mod+1')})`}
      >
        {pct}%
      </button>
      <button
        type="button"
        className="ps-cv-zoom__btn"
        onClick={() => zoomStep(1)}
        title={`${t('editor.zoom.in')} (${formatKeys('mod+=')})`}
        aria-label={t('editor.zoom.in')}
      >
        <Plus size={14} />
      </button>
      <span className="ps-cv-zoom__sep" />
      <button
        type="button"
        className="ps-cv-zoom__btn"
        onClick={fitToScreen}
        title={`${t('editor.zoom.fit')} (${formatKeys('mod+0')})`}
        aria-label={t('editor.zoom.fit')}
      >
        <Maximize size={14} />
      </button>
    </div>
  );
}
