/** Artboard panel (nothing selected): palette of the main image, title placement, text contrast check. */
import { activeArtboard, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Section } from '@/ui/properties/Section';
import { ContrastList, PaletteBlock, TitlePlacement } from './parts';

export default function ArtboardToolsPanel() {
  const t = useT();
  const abId = useEditor((s) => activeArtboard(s).id);
  return (
    <>
      <Section title={t('imagetools.contrast.title')} id="imagetools-ab-contrast">
        <ContrastList artboardId={abId} />
      </Section>
      <Section title={t('imagetools.palette.title')} id="imagetools-ab-palette">
        <PaletteBlock artboardId={abId} />
      </Section>
      <Section title={t('imagetools.title.section')} id="imagetools-ab-title">
        <TitlePlacement artboardId={abId} />
      </Section>
    </>
  );
}
