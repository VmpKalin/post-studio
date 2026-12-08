import type { LucideIcon } from 'lucide-react';
import './controls.css';

export interface SegmentOption<V extends string> {
  value: V;
  label: string;
  icon?: LucideIcon;
}

interface SegmentedProps<V extends string> {
  label: string;
  value: V | null;
  options: SegmentOption<V>[];
  onChange(v: V): void;
  /** Show only icons (labels become tooltips / aria-labels). */
  iconOnly?: boolean;
  disabled?: boolean;
}

/** Row of mutually exclusive buttons (radio group). Arrow keys move the choice. */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
  iconOnly,
  disabled,
}: SegmentedProps<V>) {
  return (
    <div
      className="ps-ui-seg"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const i = options.findIndex((o) => o.value === value);
        const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
        onChange(options[n]!.value);
        const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>('button');
        btns[n]?.focus();
      }}
    >
      {options.map((o) => {
        const Icon = o.icon;
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={iconOnly ? o.label : undefined}
            title={iconOnly ? o.label : undefined}
            tabIndex={active || (value === null && o === options[0]) ? 0 : -1}
            disabled={disabled}
            className={`ps-ui-seg__btn ${active ? 'is-active' : ''}`}
            onClick={() => onChange(o.value)}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            {!iconOnly && <span>{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
