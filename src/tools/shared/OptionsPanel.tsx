/**
 * Generic options panel for drawing tools: a list of fields bound to store.ui.toolOptions[toolId].
 */
import type { ComponentType } from 'react';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { setToolOption } from './options';
import './options.css';

export const SWATCHES = [
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#3b82f6',
  '#a855f7',
  '#111111',
  '#ffffff',
];

export type OptionField =
  | {
      type: 'color';
      key: string;
      labelKey: string;
      swatches?: string[];
      visibleIf?: (o: Record<string, unknown>) => boolean;
    }
  | {
      type: 'range';
      key: string;
      labelKey: string;
      min: number;
      max: number;
      step?: number;
      unit?: string;
      visibleIf?: (o: Record<string, unknown>) => boolean;
    }
  | { type: 'toggle'; key: string; labelKey: string; visibleIf?: (o: Record<string, unknown>) => boolean }
  | {
      type: 'choice';
      key: string;
      labelKey: string;
      choices: { value: string; labelKey: string }[];
      visibleIf?: (o: Record<string, unknown>) => boolean;
    };

/** Split a CSS color into #rrggbb and alpha (supports #rgb, #rrggbb, rgb(), rgba()). */
export function splitColor(c: string): { hex: string; alpha: number } {
  const s = c.trim();
  if (s.startsWith('#')) {
    if (s.length === 4) return { hex: `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase(), alpha: 1 };
    return { hex: s.slice(0, 7).toLowerCase(), alpha: 1 };
  }
  const m = /rgba?\(([^)]+)\)/i.exec(s);
  if (m) {
    const [r = 0, g = 0, b = 0, a = 1] = m[1]!.split(',').map((x) => parseFloat(x));
    const h = (n: number) =>
      Math.round(Math.max(0, Math.min(255, n)))
        .toString(16)
        .padStart(2, '0');
    return { hex: `#${h(r)}${h(g)}${h(b)}`, alpha: a };
  }
  return { hex: '#000000', alpha: 1 };
}

/** Join #rrggbb and alpha back into a CSS color (hex when opaque). */
export function joinColor(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${+alpha.toFixed(3)})`;
}

export function ColorField(props: {
  label: string;
  value: string;
  swatches?: string[];
  onChange(v: string): void;
}) {
  const { hex, alpha } = splitColor(props.value);
  const swatches = props.swatches ?? SWATCHES;
  return (
    <div className="ps-cv-opt__field">
      <span className="ps-label">{props.label}</span>
      <div className="ps-cv-opt__swatches">
        {swatches.map((c) => (
          <button
            key={c}
            type="button"
            className="ps-cv-opt__swatch"
            style={{ background: c }}
            aria-label={c}
            aria-pressed={c.toLowerCase() === props.value.toLowerCase()}
            onClick={() => props.onChange(c)}
          />
        ))}
        <input
          type="color"
          className="ps-cv-opt__color"
          value={hex}
          aria-label={props.label}
          onChange={(e) => props.onChange(joinColor(e.target.value, alpha))}
        />
      </div>
    </div>
  );
}

export function RangeField(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange(v: number): void;
}) {
  return (
    <label className="ps-cv-opt__field">
      <span className="ps-cv-opt__row">
        <span className="ps-label">{props.label}</span>
        <span className="ps-cv-opt__value">
          {props.value}
          {props.unit ?? ''}
        </span>
      </span>
      <input
        type="range"
        className="ps-cv-opt__range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function ToggleField(props: { label: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <label className="ps-cv-opt__toggle">
      <input type="checkbox" checked={props.value} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function ChoiceField(props: {
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  onChange(v: string): void;
}) {
  return (
    <div className="ps-cv-opt__field">
      <span className="ps-label">{props.label}</span>
      <div className="ps-cv-opt__choices" role="group" aria-label={props.label}>
        {props.choices.map((c) => (
          <button
            key={c.value}
            type="button"
            className="ps-btn ps-cv-opt__choice"
            aria-pressed={c.value === props.value}
            onClick={() => props.onChange(c.value)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Build an OptionsPanel component for a tool. */
export function createOptionsPanel<T extends object>(
  toolId: string,
  defaults: T,
  fields: OptionField[],
  titleKey?: string,
): ComponentType {
  function ToolOptionsPanel() {
    const t = useT();
    const saved = useEditor((s) => s.ui.toolOptions[toolId]);
    const o = { ...defaults, ...saved } as Record<string, unknown>;
    const set = (key: string, v: unknown) => setToolOption(toolId, { [key]: v });
    return (
      <div className="ps-cv-opt">
        {titleKey && <h3 className="ps-section__title">{t(titleKey)}</h3>}
        {fields.map((f) => {
          if (f.visibleIf && !f.visibleIf(o)) return null;
          const label = t(f.labelKey);
          switch (f.type) {
            case 'color':
              return (
                <ColorField
                  key={f.key}
                  label={label}
                  value={String(o[f.key] ?? '#000000')}
                  swatches={f.swatches}
                  onChange={(v) => set(f.key, v)}
                />
              );
            case 'range':
              return (
                <RangeField
                  key={f.key}
                  label={label}
                  value={Number(o[f.key] ?? f.min)}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  unit={f.unit}
                  onChange={(v) => set(f.key, v)}
                />
              );
            case 'toggle':
              return (
                <ToggleField key={f.key} label={label} value={!!o[f.key]} onChange={(v) => set(f.key, v)} />
              );
            case 'choice':
              return (
                <ChoiceField
                  key={f.key}
                  label={label}
                  value={String(o[f.key] ?? '')}
                  choices={f.choices.map((c) => ({ value: c.value, label: t(c.labelKey) }))}
                  onChange={(v) => set(f.key, v)}
                />
              );
          }
        })}
      </div>
    );
  }
  ToolOptionsPanel.displayName = `ToolOptions(${toolId})`;
  return ToolOptionsPanel;
}
