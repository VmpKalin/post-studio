/** Minimal accessible modal used by the projects and export dialogs. Escape is handled by the core shortcut. */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useT } from '@/i18n';
import './io.css';

interface ModalProps {
  title: string;
  onClose(): void;
  children: ReactNode;
  /** Extra buttons in the header, left of the close button. */
  actions?: ReactNode;
  footer?: ReactNode;
  narrow?: boolean;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

export function Modal({ title, onClose, children, actions, footer, narrow }: ModalProps) {
  const t = useT();
  const titleId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('[data-autofocus]') ?? ref.current;
    first?.focus();
    return () => prev?.focus?.();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null,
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
      className="ps-io-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`ps-io-modal${narrow ? ' ps-io-modal--narrow' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="ps-io-modal__head">
          <h2 id={titleId} className="ps-io-modal__title">
            {title}
          </h2>
          {actions}
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            onClick={onClose}
            aria-label={t('io.close')}
            title={t('io.close')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="ps-io-modal__body">{children}</div>
        {footer && <div className="ps-io-modal__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
