/** Sidebar section when nothing is selected: timeline settings, collage stagger, preview and export. */
import { Film, LayoutGrid, PanelBottom, Play } from 'lucide-react';
import { useMemo } from 'react';
import { activeArtboard, editor, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { applyAnim, play, seek } from '@/animation/playback';
import { applyCollageStagger, collageCells } from '@/animation/presets';
import { NumberField, sealHistory } from '@/ui/controls';
import { Section } from '@/ui/properties/Section';
import { openVideoExport, setTimelineOpen } from './actions';
import { TimelineSettings } from './TimelineSettings';
import './animation.css';

export default function ArtboardAnimationPanel() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const animated = useMemo(
    () => Object.values(doc.layers).filter((l) => l.artboardId === ab.id && l.anim?.keyframes.length).length,
    [doc.layers, ab.id],
  );
  const cells = useMemo(() => collageCells(doc, ab.id), [doc, ab.id]);
  const stagger =
    cells[0]?.anim?.preset?.id === 'collageStagger'
      ? Number(cells[0].anim.preset.params?.stagger ?? 180)
      : 180;

  const staggerCells = (ms: number, live = false) => {
    if (!live) sealHistory();
    let n = 0;
    applyAnim(
      t('animation.panel.collage'),
      (d) => {
        n = applyCollageStagger(d, ab.id, { stagger: ms });
      },
      live ? `anim:collage:${ab.id}` : undefined,
    );
    if (!live) {
      sealHistory();
      editor().toast(t('animation.panel.collageDone', { count: n }), 'success');
      seek(0);
      play();
    }
  };

  return (
    <Section title={t('animation.panel.artboardTitle')} id="animation-artboard" defaultOpen={false}>
      <p className="ps-anim-note">
        {animated ? t('animation.panel.animatedCount', { count: animated }) : t('animation.panel.noneYet')}
      </p>
      {ab.timeline && <TimelineSettings />}
      {cells.length > 1 && (
        <div className="ps-row ps-anim-row">
          <button type="button" className="ps-btn" onClick={() => staggerCells(stagger)}>
            <LayoutGrid size={15} aria-hidden="true" />
            {t('animation.panel.collage')}
          </button>
          {cells[0]?.anim?.preset?.id === 'collageStagger' && (
            <NumberField
              label="ms"
              name={t('animation.params.stagger')}
              value={stagger}
              min={0}
              max={3000}
              step={10}
              onChange={(v) => staggerCells(v, true)}
            />
          )}
        </div>
      )}
      <div className="ps-row ps-anim-row">
        <button type="button" className="ps-btn" onClick={() => setTimelineOpen(true)}>
          <PanelBottom size={15} aria-hidden="true" />
          {t('animation.panel.openTimeline')}
        </button>
        {animated > 0 && (
          <button
            type="button"
            className="ps-btn ps-btn--icon"
            title={t('animation.panel.preview')}
            aria-label={t('animation.panel.preview')}
            onClick={() => {
              setTimelineOpen(true);
              seek(0);
              play();
            }}
          >
            <Play size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="ps-row ps-anim-row">
        <button type="button" className="ps-btn" onClick={openVideoExport}>
          <Film size={15} aria-hidden="true" />
          {t('animation.panel.exportVideo')}
        </button>
      </div>
    </Section>
  );
}
