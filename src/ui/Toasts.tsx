import { useEffect } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import './Toasts.css';

const HIDE_MS = 3500;

/** Bottom-center toast for ui.toast. Auto-hides after 3.5 s. */
export function Toasts() {
  const t = useT();
  const toast = useEditor((s) => s.ui.toast);

  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    const tm = window.setTimeout(
      () => {
        if (useEditor.getState().ui.toast?.id === id) useEditor.getState().setUi({ toast: null });
      },
      toast.kind === 'error' ? HIDE_MS + 1500 : HIDE_MS,
    );
    return () => window.clearTimeout(tm);
  }, [toast]);

  const Icon = toast?.kind === 'error' ? CircleAlert : toast?.kind === 'success' ? CircleCheck : Info;
  return (
    <div className="ps-ui-toasts" aria-live={toast?.kind === 'error' ? 'assertive' : 'polite'} role="status">
      {toast && (
        <div key={toast.id} className={`ps-ui-toast ps-ui-toast--${toast.kind}`}>
          <Icon size={16} aria-hidden="true" />
          <span className="ps-ui-toast__text">{toast.text}</span>
          <button
            type="button"
            className="ps-ui-toast__close"
            aria-label={t('ui.common.close')}
            onClick={() => useEditor.getState().setUi({ toast: null })}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
