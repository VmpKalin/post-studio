/** Image panel (one image layer selected): background removal, auto-enhance, upscale hint, palette, title. */
import { Eraser, ImageUpscale, Undo2, WandSparkles } from 'lucide-react';
import { singleSelected, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Tooltip, withKeys } from '@/ui/controls';
import { Section } from '@/ui/properties/Section';
import { removeImageBackground } from '@/features/bgremove/api';
import { autoEnhanceLayer, upscaleLayer } from './actions';
import { canRestore, restoreOriginal } from './assetSwap';
import { exportUpsampling, looksBlurry, readExportScale } from './blur';
import { JobStatus, PaletteBlock, TitlePlacement } from './parts';
import { useImageTools } from './state';

export default function ImageToolsPanel() {
  const t = useT();
  const layer = useEditor((s) => singleSelected(s));
  const meta = useEditor((s) => (layer?.type === 'image' ? s.doc.assets[layer.assetId] : undefined));
  const job = useImageTools((s) => (layer ? s.jobs[layer.id] : undefined));
  if (layer?.type !== 'image') return null;

  const factor = exportUpsampling(layer, meta, readExportScale());
  const blurry = looksBlurry(factor);
  const restorable = canRestore(layer);
  const busy = !!job;

  return (
    <>
      <Section title={t('imagetools.image.title')} id="imagetools-image">
        <div className="ps-feat-it__actions">
          <Tooltip label={t('imagetools.bg.hint')} keys="shift+b">
            <button
              type="button"
              className="ps-btn"
              disabled={busy}
              data-testid="imagetools-remove-bg"
              aria-label={withKeys(t('imagetools.bg.action'), 'shift+b')}
              onClick={() => void removeImageBackground(layer.id)}
            >
              <Eraser size={15} aria-hidden="true" />
              {t('imagetools.bg.action')}
            </button>
          </Tooltip>
          <Tooltip label={t('imagetools.enhance.hint')} keys="shift+e">
            <button
              type="button"
              className="ps-btn"
              disabled={busy}
              data-testid="imagetools-enhance"
              aria-label={withKeys(t('imagetools.enhance.action'), 'shift+e')}
              onClick={() => void autoEnhanceLayer(layer.id)}
            >
              <WandSparkles size={15} aria-hidden="true" />
              {t('imagetools.enhance.action')}
            </button>
          </Tooltip>
        </div>
        {restorable && (
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-feat-it__grow"
            disabled={busy}
            data-testid="imagetools-restore"
            onClick={() => restoreOriginal(layer.id)}
          >
            <Undo2 size={15} aria-hidden="true" />
            {t('imagetools.restore.action')}
          </button>
        )}
        {job && <JobStatus job={job} />}
        {blurry && (
          <div className="ps-feat-it__hint" data-testid="imagetools-blur-hint">
            <p>{t('imagetools.upscale.blurry', { factor: factor.toFixed(1) })}</p>
            <Tooltip label={t('imagetools.upscale.honest')} keys="shift+u">
              <button
                type="button"
                className="ps-btn"
                disabled={busy}
                data-testid="imagetools-upscale"
                aria-label={withKeys(t('imagetools.upscale.action'), 'shift+u')}
                onClick={() => void upscaleLayer(layer.id)}
              >
                <ImageUpscale size={15} aria-hidden="true" />
                {t('imagetools.upscale.action')}
              </button>
            </Tooltip>
            <p className="ps-ui-props__note">{t('imagetools.upscale.honest')}</p>
          </div>
        )}
      </Section>
      <Section title={t('imagetools.palette.title')} id="imagetools-image-palette">
        <PaletteBlock artboardId={layer.artboardId} layerId={layer.id} />
      </Section>
      <Section title={t('imagetools.title.section')} id="imagetools-image-title">
        <TitlePlacement artboardId={layer.artboardId} scopeLayerId={layer.id} />
      </Section>
    </>
  );
}
