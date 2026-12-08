import { Crop } from 'lucide-react';
import { useEditor } from '@/core/store';
import { NO_ADJUSTMENTS, type ImageAdjustments, type ImageLayer } from '@/core/types';
import { getTool } from '@/plugins/registry';
import { useT } from '@/i18n';
import { Slider } from '../controls';
import { editLayers, setNested, setProps } from './edit';
import { ShadowEditor, StrokeEditor } from './editors';
import { Section } from './Section';

export const ADJUSTMENT_PRESETS: { id: string; labelKey: string; value: ImageAdjustments }[] = [
  // "Auto" is a mild, safe boost until a histogram based auto-enhance exists.
  {
    id: 'auto',
    labelKey: 'ui.adjust.presets.auto',
    value: { brightness: 0.04, contrast: 0.1, saturation: 0.12, warmth: 0.02, sharpen: 0.25 },
  },
  {
    id: 'bright',
    labelKey: 'ui.adjust.presets.bright',
    value: { ...NO_ADJUSTMENTS, brightness: 0.15, contrast: 0.05 },
  },
  {
    id: 'contrast',
    labelKey: 'ui.adjust.presets.contrast',
    value: { ...NO_ADJUSTMENTS, contrast: 0.25, saturation: 0.05 },
  },
  {
    id: 'warm',
    labelKey: 'ui.adjust.presets.warm',
    value: { ...NO_ADJUSTMENTS, warmth: 0.3, saturation: 0.05 },
  },
  { id: 'cool', labelKey: 'ui.adjust.presets.cool', value: { ...NO_ADJUSTMENTS, warmth: -0.3 } },
  { id: 'bw', labelKey: 'ui.adjust.presets.bw', value: { ...NO_ADJUSTMENTS, saturation: -1, contrast: 0.1 } },
  { id: 'reset', labelKey: 'ui.adjust.presets.reset', value: { ...NO_ADJUSTMENTS } },
];

const SLIDERS: { key: keyof ImageAdjustments; min: number }[] = [
  { key: 'brightness', min: -1 },
  { key: 'contrast', min: -1 },
  { key: 'saturation', min: -1 },
  { key: 'warmth', min: -1 },
  { key: 'sharpen', min: 0 },
];

export function ImageProps({ layer }: { layer: ImageLayer }) {
  const t = useT();
  const ids = [layer.id];
  const setTool = useEditor((s) => s.setTool);
  const select = useEditor((s) => s.select);
  const hasCrop = !!getTool('crop');
  const maxRadius = Math.round(Math.min(layer.transform.width, layer.transform.height) / 2);

  return (
    <>
      <Section title={t('ui.props.image')}>
        <button
          type="button"
          className="ps-btn ps-ui-props__wide"
          disabled={!hasCrop}
          title={hasCrop ? undefined : t('ui.props.cropUnavailable')}
          onClick={() => {
            select([layer.id]);
            setTool('crop');
          }}
        >
          <Crop size={15} />
          {t('ui.props.crop')}
        </button>
        <Slider
          label={t('ui.props.cornerRadius')}
          value={Math.min(layer.cornerRadius, maxRadius)}
          min={0}
          max={Math.max(1, maxRadius)}
          defaultValue={0}
          format={(v) => `${Math.round(v)} px`}
          onChange={(v) => setProps(ids, { cornerRadius: v })}
        />
        <StrokeEditor
          label={t('ui.props.stroke')}
          value={layer.stroke}
          onChange={(v) => setProps(ids, { stroke: v })}
        />
        <ShadowEditor value={layer.shadow} onChange={(v) => setProps(ids, { shadow: v })} />
      </Section>

      <Section title={t('ui.adjust.title')} id="adjust">
        <div className="ps-ui-props__chips" role="group" aria-label={t('ui.adjust.presetsLabel')}>
          {ADJUSTMENT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="ps-btn ps-ui-props__chip"
              onClick={() =>
                editLayers(
                  ids,
                  'adjust.preset',
                  (d, id) => {
                    const l = d.layers[id];
                    if (l?.type === 'image') l.adjustments = { ...p.value };
                  },
                  t(p.labelKey),
                )
              }
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
        {SLIDERS.map(({ key, min }) => (
          <Slider
            key={key}
            label={t(`ui.adjust.${key}`)}
            value={layer.adjustments[key]}
            min={min}
            max={1}
            step={0.01}
            defaultValue={0}
            format={(v) => `${v > 0 && min < 0 ? '+' : ''}${Math.round(v * 100)}`}
            onChange={(v) => setNested(ids, 'adjustments', { [key]: v }, key)}
          />
        ))}
      </Section>
    </>
  );
}
