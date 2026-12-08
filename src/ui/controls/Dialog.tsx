import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useT } from '@/i18n';
import './controls.css';

interface DialogProps {
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  className?: string;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal dialog: backdrop, focus trap, Esc to close, focus restored on close. */
export function Dialog({ title, onClose, children, footer, width = 520, className }: DialogProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first =
      el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? el)?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter(
      (x) => x.offsetParent !== null || x === document.activeElement,
    );
    if (!items.length) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className="ps-ui-dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`ps-ui-dialog ${className ?? ''}`}
        style={{ width: `min(${width}px, calc(100vw - 24px))` }}
        onKeyDown={onKeyDown}
      >
        <header className="ps-ui-dialog__head">
          <h2 id={titleId} className="ps-ui-dialog__title">
            {title}
          </h2>
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            aria-label={t('ui.common.close')}
            title={t('ui.common.close')}
            onClick={() => closeRef.current()}
          >
            <X size={16} />
          </button>
        </header>
        <div className="ps-ui-dialog__body">{children}</div>
        {footer && <footer className="ps-ui-dialog__foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
