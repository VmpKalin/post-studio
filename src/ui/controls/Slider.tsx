import { useId } from 'react';
import { sealHistory } from './commit';
import './controls.css';

interface SliderProps {
  label: string;
  value: number;
  onChange(v: number): void;
  min: number;
  max: number;
  step?: number;
  /** Value set on double click. */
  defaultValue?: number;
  /** Readout text. Default: value rounded to the step. */
  format?(v: number): string;
  disabled?: boolean;
}

/** Range slider with label and value readout. Double click resets. One drag = one undo step. */
export function Slider({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  defaultValue,
  format,
  disabled,
}: SliderProps) {
  const id = useId();
  const pct = ((value - min) / (max - min || 1)) * 100;
  const decimals = step < 1 ? Math.min(3, String(step).split('.')[1]?.length ?? 2) : 0;
  return (
    <div className={`ps-ui-slider ${disabled ? 'is-disabled' : ''}`}>
      <div className="ps-ui-slider__head">
        <label htmlFor={id} className="ps-label">
          {label}
        </label>
        <span className="ps-ui-slider__value">{format ? format(value) : value.toFixed(decimals)}</span>
      </div>
      <input
        id={id}
        type="range"
        className="ps-ui-slider__input"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        style={{ ['--ps-ui-fill' as string]: `${Math.max(0, Math.min(100, pct))}%` }}
        title={defaultValue !== undefined ? undefined : label}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onPointerUp={sealHistory}
        onKeyUp={sealHistory}
        onBlur={sealHistory}
        onDoubleClick={() => {
          if (defaultValue === undefined) return;
          sealHistory();
          onChange(defaultValue);
          sealHistory();
        }}
      />
    </div>
  );
}
