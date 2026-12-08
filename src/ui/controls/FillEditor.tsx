import { Minus, Plus } from 'lucide-react';
import type { AssetMeta, Fill, GradientStop } from '@/core/types';
import { useT } from '@/i18n';
import { parseColor } from './color';
import { ColorField } from './ColorField';
import { Select } from './Select';
import { Slider } from './Slider';
import './controls.css';

type FillType = Fill['type'];

interface FillEditorProps {
  label: string;
  value: Fill;
  onChange(f: Fill): void;
  /** Offer "blurred image" (artboard backgrounds). */
  allowImage?: boolean;
  allowNone?: boolean;
  assets?: AssetMeta[];
}

function firstColor(f: Fill): string {
  if (f.type === 'solid') return f.color;
  if (f.type === 'linear' || f.type === 'radial') return f.stops[0]?.color ?? '#ffffff';
  return '#ffffff';
}

function defaultStops(f: Fill): GradientStop[] {
  if (f.type === 'linear' || f.type === 'radial') return f.stops.map((s) => ({ ...s }));
  const c = firstColor(f);
  return [
    { offset: 0, color: c === '#ffffff' ? '#2f6df6' : c },
    { offset: 1, color: '#7c3aed' },
  ];
}

/** Convert a fill to another type, keeping colors where it makes sense. */
export function convertFill(f: Fill, type: FillType, assets: AssetMeta[] = []): Fill {
  switch (type) {
    case 'none':
      return { type: 'none' };
    case 'solid':
      return { type: 'solid', color: firstColor(f) };
    case 'linear':
      return { type: 'linear', angle: f.type === 'linear' ? f.angle : 135, stops: defaultStops(f) };
    case 'radial':
      return { type: 'radial', stops: defaultStops(f) };
    case 'image-blur':
      return f.type === 'image-blur'
        ? f
        : { type: 'image-blur', assetId: assets[0]?.id ?? '', blur: 60, dim: 0.2 };
  }
}

/** Middle color for a new stop. */
function midColor(a: string, b: string): string {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return a;
  const h = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  return `#${h((x.r + y.r) / 2)}${h((x.g + y.g) / 2)}${h((x.b + y.b) / 2)}`;
}

/** Editor for Fill: none / solid / linear gradient / radial gradient / blurred image. */
export function FillEditor({
  label,
  value,
  onChange,
  allowImage,
  allowNone = true,
  assets = [],
}: FillEditorProps) {
  const t = useT();
  const types: { value: FillType; label: string; disabled?: boolean }[] = [
    ...(allowNone ? [{ value: 'none' as const, label: t('ui.fill.none') }] : []),
    { value: 'solid', label: t('ui.fill.solid') },
    { value: 'linear', label: t('ui.fill.linear') },
    { value: 'radial', label: t('ui.fill.radial') },
    ...(allowImage
      ? [{ value: 'image-blur' as const, label: t('ui.fill.imageBlur'), disabled: assets.length === 0 }]
      : []),
  ];

  const setStops = (stops: GradientStop[]) => {
    if (value.type === 'linear') onChange({ ...value, stops });
    else if (value.type === 'radial') onChange({ ...value, stops });
  };

  return (
    <div className="ps-ui-fill">
      <div className="ps-row">
        <Select
          label={label}
          value={value.type}
          options={types}
          onChange={(v) => onChange(convertFill(value, v, assets))}
        />
        {value.type === 'solid' && (
          <ColorField label={label} value={value.color} onChange={(c) => onChange({ ...value, color: c })} />
        )}
      </div>

      {(value.type === 'linear' || value.type === 'radial') && (
        <div className="ps-ui-fill__stops">
          {value.type === 'linear' && (
            <Slider
              label={t('ui.fill.angle')}
              value={value.angle}
              min={0}
              max={360}
              step={1}
              defaultValue={135}
              format={(v) => `${Math.round(v)}°`}
              onChange={(angle) => onChange({ ...value, angle })}
            />
          )}
          <div
            className="ps-ui-fill__preview"
            aria-hidden="true"
            style={{
              background:
                value.type === 'linear'
                  ? `linear-gradient(${value.angle + 90}deg, ${value.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})`
                  : `radial-gradient(circle, ${value.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})`,
            }}
          />
          {value.stops.map((s, i) => (
            <div className="ps-row ps-ui-fill__stop" key={i}>
              <ColorField
                label={t('ui.fill.stop', { n: i + 1 })}
                value={s.color}
                compact
                onChange={(c) => setStops(value.stops.map((x, j) => (j === i ? { ...x, color: c } : x)))}
              />
              <input
                type="range"
                className="ps-ui-slider__input"
                min={0}
                max={100}
                aria-label={t('ui.fill.stopPos', { n: i + 1 })}
                value={Math.round(s.offset * 100)}
                style={{ ['--ps-ui-fill' as string]: `${Math.round(s.offset * 100)}%` }}
                onChange={(e) =>
                  setStops(
                    value.stops.map((x, j) =>
                      j === i ? { ...x, offset: parseInt(e.target.value, 10) / 100 } : x,
                    ),
                  )
                }
              />
              <span className="ps-ui-slider__value">{Math.round(s.offset * 100)}%</span>
              {value.stops.length > 2 && (
                <button
                  type="button"
                  className="ps-btn ps-btn--ghost ps-btn--icon"
                  aria-label={t('ui.fill.removeStop')}
                  title={t('ui.fill.removeStop')}
                  onClick={() => setStops(value.stops.filter((_, j) => j !== i))}
                >
                  <Minus size={14} />
                </button>
              )}
            </div>
          ))}
          {value.stops.length < 3 && (
            <button
              type="button"
              className="ps-btn ps-btn--ghost"
              onClick={() => {
                const a = value.stops[0]!;
                const b = value.stops[value.stops.length - 1]!;
                const mid: GradientStop = {
                  offset: (a.offset + b.offset) / 2,
                  color: midColor(a.color, b.color),
                };
                setStops([...value.stops.slice(0, -1), mid, b].sort((x, y) => x.offset - y.offset));
              }}
            >
              <Plus size={14} />
              {t('ui.fill.addStop')}
            </button>
          )}
        </div>
      )}

      {value.type === 'image-blur' && (
        <div className="ps-ui-fill__stops">
          <Select
            label={t('ui.fill.image')}
            showLabel
            value={value.assetId || null}
            options={assets.map((a) => ({ value: a.id, label: a.name }))}
            onChange={(assetId) => onChange({ ...value, assetId })}
          />
          <Slider
            label={t('ui.fill.blur')}
            value={value.blur}
            min={0}
            max={200}
            defaultValue={60}
            onChange={(blur) => onChange({ ...value, blur })}
          />
          <Slider
            label={t('ui.fill.dim')}
            value={value.dim}
            min={0}
            max={0.9}
            step={0.01}
            defaultValue={0.2}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(dim) => onChange({ ...value, dim })}
          />
        </div>
      )}
    </div>
  );
}
