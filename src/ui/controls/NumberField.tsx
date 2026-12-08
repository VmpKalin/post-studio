import { useEffect, useRef, useState, type ReactNode } from 'react';
import { sealHistory } from './commit';
import './controls.css';

interface NumberFieldProps {
  /** Short visible label (e.g. "X", "W") or an icon. Drag it to scrub the value. */
  label: ReactNode;
  /** Accessible name. */
  name: string;
  /** null = mixed values in a multi-selection. */
  value: number | null;
  onChange(v: number): void;
  step?: number;
  min?: number;
  max?: number;
  /** Decimal places shown and kept. */
  precision?: number;
  unit?: string;
  disabled?: boolean;
  /** Multiplier from display to stored value (e.g. 100 for percent of 0..1). */
  scale?: number;
}

const clamp = (v: number, lo = -Infinity, hi = Infinity) => Math.min(hi, Math.max(lo, v));

/** Numeric input with a drag-to-scrub label. Arrow keys step (Shift = x10). */
export function NumberField({
  label,
  name,
  value,
  onChange,
  step = 1,
  min,
  max,
  precision = 0,
  unit,
  disabled,
  scale = 1,
}: NumberFieldProps) {
  const shown = value === null ? '' : String(round(value * scale, precision));
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);

  const emit = (display: number) => {
    const v = clamp(round(display, precision), min, max) / scale;
    if (Number.isFinite(v)) onChange(v);
  };

  const commitText = () => {
    const n = evalNumber(text);
    if (n === null) setText(shown);
    else emit(n);
  };

  return (
    <label className={`ps-ui-num ${disabled ? 'is-disabled' : ''}`}>
      <span
        className="ps-ui-num__label"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (disabled || value === null || e.button !== 0) return;
          e.preventDefault();
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, start: value * scale, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) < 2 && !d.moved) return;
          d.moved = true;
          const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          emit(d.start + Math.round(dx / 2) * step * mult);
        }}
        onPointerUp={() => {
          if (drag.current?.moved) sealHistory();
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
          sealHistory();
        }}
      >
        {label}
      </span>
      <input
        className="ps-ui-num__input"
        inputMode="decimal"
        aria-label={name}
        disabled={disabled}
        value={text}
        placeholder={value === null ? '—' : undefined}
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onBlur={() => {
          focused.current = false;
          commitText();
          sealHistory();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitText();
            sealHistory();
          } else if (e.key === 'Escape') {
            setText(shown);
            e.currentTarget.blur();
            e.preventDefault();
            e.stopPropagation();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const cur = evalNumber(text) ?? (value ?? 0) * scale;
            const next = cur + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            const v = clamp(round(next, precision), min, max);
            setText(String(v));
            emit(v);
          }
        }}
      />
      {unit && <span className="ps-ui-num__unit">{unit}</span>}
    </label>
  );
}

function round(v: number, p: number): number {
  const k = 10 ** p;
  return Math.round(v * k) / k;
}

/** Parse a number or a tiny expression like "100+20", "50*2", "1080/3". */
export function evalNumber(s: string): number | null {
  const str = s.replace(',', '.').replace(/\s+/g, '');
  if (!str) return null;
  const m = /^(-?\d*\.?\d+)(?:([+\-*/])(-?\d*\.?\d+))?$/.exec(str);
  if (!m) return null;
  const a = parseFloat(m[1]!);
  if (!m[2]) return a;
  const b = parseFloat(m[3]!);
  switch (m[2]) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? null : a / b;
  }
  return null;
}
