/** Text panel (one text layer selected): contrast of this text, palette colors, move into a calm area. */
import { singleSelected, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Section } from '@/ui/properties/Section';
import { ContrastList, PaletteBlock, TitlePlacement } from './parts';

export default function TextToolsPanel() {
  const t = useT();
  const layer = useEditor((s) => singleSelected(s));
  if (layer?.type !== 'text') return null;
  return (
    <Section title={t('imagetools.text.title')} id="imagetools-text">
      <ContrastList artboardId={layer.artboardId} onlyLayerId={layer.id} />
      <PaletteBlock artboardId={layer.artboardId} textLayerId={layer.id} />
      <span className="ps-label">{t('imagetools.text.place')}</span>
      <TitlePlacement artboardId={layer.artboardId} targetLayerId={layer.id} />
    </Section>
  );
}
