import './controls.css';

export interface SelectOption<V extends string | number> {
  value: V;
  label: string;
  disabled?: boolean;
}

interface SelectProps<V extends string | number> {
  value: V | null;
  options: SelectOption<V>[];
  onChange(v: V): void;
  /** Accessible name. */
  label: string;
  /** Show the label above the select. */
  showLabel?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Native select (best on touch devices) with typed values. */
export function Select<V extends string | number>({
  value,
  options,
  onChange,
  label,
  showLabel,
  disabled,
  className,
}: SelectProps<V>) {
  const select = (
    <select
      className={`ps-select ps-ui-select ${className ?? ''}`}
      aria-label={label}
      value={value === null ? '' : String(value)}
      disabled={disabled}
      onChange={(e) => {
        const opt = options.find((o) => String(o.value) === e.target.value);
        if (opt) onChange(opt.value);
      }}
    >
      {value === null && <option value="">—</option>}
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
  if (!showLabel) return select;
  return (
    <label className="ps-ui-field">
      <span className="ps-label">{label}</span>
      {select}
    </label>
  );
}
