import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import './controls.css';

export type Placement = 'bottom-start' | 'bottom-end' | 'right-start' | 'top-start' | 'top-end';

interface PopoverProps {
  open: boolean;
  onClose(): void;
  anchor: RefObject<HTMLElement | null>;
  placement?: Placement;
  /** Accessible name of the popover. */
  label: string;
  role?: 'dialog' | 'menu';
  className?: string;
  children: ReactNode;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Floating panel anchored to an element. Closes on outside pointer down and on Esc; focus returns to the anchor. */
export function Popover({
  open,
  onClose,
  anchor,
  placement = 'bottom-start',
  label,
  role = 'dialog',
  className,
  children,
}: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const a = anchor.current;
      const el = ref.current;
      if (!a || !el) return;
      const r = a.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const gap = 6;
      let left: number;
      let top: number;
      if (placement === 'right-start') {
        left = r.right + gap;
        top = r.top;
        if (left + w > vw - 8) left = Math.max(8, r.left - w - gap);
      } else {
        left = placement.endsWith('end') ? r.right - w : r.left;
        top = placement.startsWith('top') ? r.top - h - gap : r.bottom + gap;
        if (top + h > vh - 8 && r.top - h - gap > 8) top = r.top - h - gap;
        if (top < 8 && r.bottom + gap + h < vh) top = r.bottom + gap;
      }
      left = Math.max(8, Math.min(left, vw - w - 8));
      top = Math.max(8, Math.min(top, vh - h - 8));
      setPos({ left, top });
    };
    place();
    const el = ref.current;
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(place) : null;
    if (ro && el) ro.observe(el);
    window.addEventListener('resize', place);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open, anchor, placement]);

  useEffect(() => {
    if (!open) return;
    const a = anchor.current;
    const root = ref.current;
    const first =
      ref.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || a?.contains(t)) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      // Return focus to the anchor when focus was inside the popover.
      const active = document.activeElement;
      if (!active || active === document.body || root?.contains(active)) a?.focus({ preventScroll: true });
    };
  }, [open, anchor]);

  if (!open) return null;
  return createPortal(
    <div
      ref={ref}
      role={role}
      aria-label={label}
      className={`ps-ui-popover ${className ?? ''}`}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          closeRef.current();
        } else if (role === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
          if (!items.length) return;
          e.preventDefault();
          const i = items.indexOf(document.activeElement as HTMLElement);
          const n = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
          items[n]?.focus();
        }
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Open state + anchor ref for a popover trigger. */
export function usePopover<T extends HTMLElement = HTMLButtonElement>() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<T>(null);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  const close = useCallback(() => setOpen(false), []);
  return { open, setOpen, toggle, close, anchor };
}
