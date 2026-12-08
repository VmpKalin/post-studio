/** Sidebar section for a selected image or text layer: one-click presets and their params. */
import { PanelBottom } from 'lucide-react';
import { singleSelected, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Section } from '@/ui/properties/Section';
import { setTimelineOpen } from './actions';
import { PresetEditor } from './PresetEditor';
import './animation.css';

export default function LayerAnimationPanel() {
  const t = useT();
  const layer = useEditor((s) => singleSelected(s));
  if (!layer) return null;
  return (
    <Section
      title={t('animation.panel.layerTitle')}
      id="animation-layer"
      defaultOpen={false}
      actions={
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          title={t('animation.panel.openTimeline')}
          aria-label={t('animation.panel.openTimeline')}
          onClick={() => setTimelineOpen(true)}
        >
          <PanelBottom size={15} aria-hidden="true" />
        </button>
      }
    >
      <PresetEditor layer={layer} />
    </Section>
  );
}
