import './controls.css';

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange(v: boolean): void;
  disabled?: boolean;
  /** Hide the visible text (still used as accessible name). */
  hideLabel?: boolean;
}

/** On / off switch. */
export function Toggle({ label, checked, onChange, disabled, hideLabel }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={hideLabel ? label : undefined}
      disabled={disabled}
      className="ps-ui-toggle"
      onClick={() => onChange(!checked)}
    >
      {!hideLabel && <span className="ps-ui-toggle__text">{label}</span>}
      <span className="ps-ui-toggle__track" aria-hidden="true">
        <span className="ps-ui-toggle__thumb" />
      </span>
    </button>
  );
}
