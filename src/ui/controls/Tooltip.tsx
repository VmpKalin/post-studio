import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { formatKeys } from '@/core/shortcuts';
import './controls.css';

export type Side = 'top' | 'bottom' | 'left' | 'right';

interface TooltipProps {
  label: string;
  /** Shortcut in registry syntax, e.g. "mod+z". */
  keys?: string;
  side?: Side;
  children: ReactElement<Record<string, unknown>>;
}

/** Hover / focus tooltip with an optional shortcut. The child should already have an aria-label. */
export function Tooltip({ label, keys, side = 'bottom', children }: TooltipProps) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const show = (el: HTMLElement, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const r = el.getBoundingClientRect();
      const gap = 8;
      const p =
        side === 'right'
          ? { x: r.right + gap, y: r.top + r.height / 2 }
          : side === 'left'
            ? { x: r.left - gap, y: r.top + r.height / 2 }
            : side === 'top'
              ? { x: r.left + r.width / 2, y: r.top - gap }
              : { x: r.left + r.width / 2, y: r.bottom + gap };
      setPos(p);
    }, delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setPos(null);
  };

  const props = children.props;
  const child = cloneElement(children, {
    'aria-describedby': pos ? id : undefined,
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') show(e.currentTarget, 450);
      (props.onPointerEnter as ((e: unknown) => void) | undefined)?.(e);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      hide();
      (props.onPointerLeave as ((e: unknown) => void) | undefined)?.(e);
    },
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      hide();
      (props.onPointerDown as ((e: unknown) => void) | undefined)?.(e);
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(':focus-visible')) show(e.currentTarget, 150);
      (props.onFocus as ((e: unknown) => void) | undefined)?.(e);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      hide();
      (props.onBlur as ((e: unknown) => void) | undefined)?.(e);
    },
  });

  return (
    <>
      {child}
      {pos &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className={`ps-ui-tooltip ps-ui-tooltip--${side}`}
            style={{ left: pos.x, top: pos.y }}
          >
            <span>{label}</span>
            {keys && <span className="ps-kbd">{formatKeys(keys)}</span>}
          </div>,
          document.body,
        )}
    </>
  );
}

/** "Label (Ctrl + Z)" for title / aria-label attributes. */
export function withKeys(label: string, keys?: string): string {
  return keys ? `${label} (${formatKeys(keys)})` : label;
}
