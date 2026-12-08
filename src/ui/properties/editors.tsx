/** Reusable editors for nested style objects: stroke, shadow. */
import type { Shadow, Stroke } from '@/core/types';
import { useT } from '@/i18n';
import { ColorField, NumberField, Slider, Toggle } from '../controls';

export function StrokeEditor({
  label,
  value,
  onChange,
  max = 40,
}: {
  label: string;
  value: Stroke;
  onChange(v: Stroke): void;
  max?: number;
}) {
  const t = useT();
  return (
    <div className="ps-ui-props__stack">
      <Toggle label={label} checked={value.enabled} onChange={(enabled) => onChange({ ...value, enabled })} />
      {value.enabled && (
        <>
          <ColorField
            label={t('ui.props.color')}
            value={value.color}
            onChange={(color) => onChange({ ...value, color })}
          />
          <Slider
            label={t('ui.props.width')}
            value={value.width}
            min={0}
            max={max}
            step={0.5}
            defaultValue={2}
            format={(v) => `${v} px`}
            onChange={(width) => onChange({ ...value, width })}
          />
        </>
      )}
    </div>
  );
}

export function ShadowEditor({ value, onChange }: { value: Shadow; onChange(v: Shadow): void }) {
  const t = useT();
  return (
    <div className="ps-ui-props__stack">
      <Toggle
        label={t('ui.props.shadow')}
        checked={value.enabled}
        onChange={(enabled) => onChange({ ...value, enabled })}
      />
      {value.enabled && (
        <>
          <ColorField
            label={t('ui.props.shadowColor')}
            value={value.color}
            onChange={(color) => onChange({ ...value, color })}
          />
          <Slider
            label={t('ui.props.blur')}
            value={value.blur}
            min={0}
            max={120}
            defaultValue={24}
            format={(v) => `${v} px`}
            onChange={(blur) => onChange({ ...value, blur })}
          />
          <div className="ps-row">
            <NumberField
              label="X"
              name={t('ui.props.offsetX')}
              value={value.offsetX}
              onChange={(offsetX) => onChange({ ...value, offsetX })}
            />
            <NumberField
              label="Y"
              name={t('ui.props.offsetY')}
              value={value.offsetY}
              onChange={(offsetY) => onChange({ ...value, offsetY })}
            />
          </div>
        </>
      )}
    </div>
  );
}
