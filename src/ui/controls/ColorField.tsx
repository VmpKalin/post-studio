import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { formatColor, getRecentColors, normalizeHexInput, parseColor, pushRecentColor, toHex } from './color';
import { sealHistory } from './commit';
import { Popover, usePopover } from './Popover';
import './controls.css';

interface ColorFieldProps {
  /** Accessible name, e.g. "Text color". */
  label: string;
  value: string;
  onChange(v: string): void;
  allowAlpha?: boolean;
  /** Hide the inline hex input (compact rows). */
  compact?: boolean;
  disabled?: boolean;
}

const PALETTE = [
  '#ffffff',
  '#f4f5f7',
  '#9ca3af',
  '#4b5563',
  '#15171c',
  '#000000',
  '#ef4444',
  '#f97316',
  '#facc15',
  '#22c55e',
  '#06b6d4',
  '#2f6df6',
  '#7c3aed',
  '#ec4899',
];

/** Swatch + hex text; the swatch opens a popover with the native picker, alpha and recent colors. */
export function ColorField({
  label,
  value,
  onChange,
  allowAlpha = true,
  compact,
  disabled,
}: ColorFieldProps) {
  const t = useT();
  const pop = usePopover();
  const rgba = parseColor(value) ?? { r: 0, g: 0, b: 0, a: 1 };
  const [hex, setHex] = useState(toHex(rgba));
  const [recent, setRecent] = useState<string[]>([]);
  const openedWith = useRef(value);

  useEffect(() => setHex(toHex(rgba)), [value]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pop.open) return;
    openedWith.current = value;
    setRecent(getRecentColors());
  }, [pop.open]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    pop.close();
    sealHistory();
    if (value !== openedWith.current) setRecent(pushRecentColor(value));
  };

  const commitHex = (s: string) => {
    const v = normalizeHexInput(s, rgba.a);
    if (v) {
      onChange(v);
      sealHistory();
    } else setHex(toHex(rgba));
  };

  const hexInput = (autoFocus = false) => (
    <input
      className="ps-input ps-ui-color__hex"
      aria-label={`${label}: HEX`}
      value={hex}
      spellCheck={false}
      maxLength={9}
      disabled={disabled}
      data-autofocus={autoFocus ? '' : undefined}
      onChange={(e) => setHex(e.target.value)}
      onBlur={(e) => commitHex(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commitHex(e.currentTarget.value);
      }}
    />
  );

  return (
    <div className="ps-ui-color">
      <button
        ref={pop.anchor}
        type="button"
        className="ps-ui-swatch"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        disabled={disabled}
        onClick={() => (pop.open ? close() : pop.setOpen(true))}
      >
        <span style={{ background: value }} />
      </button>
      {!compact && hexInput()}
      {allowAlpha && !compact && <span className="ps-ui-color__alpha">{Math.round(rgba.a * 100)}%</span>}
      <Popover open={pop.open} onClose={close} anchor={pop.anchor} label={label} className="ps-ui-color__pop">
        <div className="ps-ui-color__picker">
          <input
            type="color"
            aria-label={label}
            value={toHex(rgba)}
            onChange={(e) => {
              const c = parseColor(e.target.value);
              if (c) onChange(formatColor({ ...c, a: rgba.a }));
            }}
          />
          {hexInput(true)}
        </div>
        {allowAlpha && (
          <div className="ps-ui-color__alpharow">
            <span className="ps-label">{t('ui.color.opacity')}</span>
            <input
              type="range"
              min={0}
              max={100}
              aria-label={t('ui.color.opacity')}
              value={Math.round(rgba.a * 100)}
              className="ps-ui-slider__input"
              style={{ ['--ps-ui-fill' as string]: `${Math.round(rgba.a * 100)}%` }}
              onChange={(e) => onChange(formatColor({ ...rgba, a: parseInt(e.target.value, 10) / 100 }))}
              onPointerUp={sealHistory}
            />
            <span className="ps-ui-slider__value">{Math.round(rgba.a * 100)}%</span>
          </div>
        )}
        <SwatchGrid
          title={t('ui.color.palette')}
          colors={PALETTE}
          onPick={(c) => {
            onChange(formatColor({ ...parseColor(c)!, a: rgba.a }));
            sealHistory();
          }}
        />
        {recent.length > 0 && (
          <SwatchGrid
            title={t('ui.color.recent')}
            colors={recent}
            onPick={(c) => {
              onChange(c);
              sealHistory();
            }}
          />
        )}
      </Popover>
    </div>
  );
}

function SwatchGrid({ title, colors, onPick }: { title: string; colors: string[]; onPick(c: string): void }) {
  return (
    <div className="ps-ui-color__grid-wrap">
      <div className="ps-label">{title}</div>
      <div className="ps-ui-color__grid">
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            className="ps-ui-swatch ps-ui-swatch--small"
            aria-label={c}
            title={c}
            onClick={() => onPick(c)}
          >
            <span style={{ background: c }} />
          </button>
        ))}
      </div>
    </div>
  );
}
