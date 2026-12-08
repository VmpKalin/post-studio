/** Small shared UI pieces of the AI module: error box, busy row with cancel, "set up a key" hint. */
import { AlertTriangle, Loader2, Settings, X } from 'lucide-react';
import { errorMessageKey } from '@/ai/errors';
import { getSettings } from '@/ai/keys';
import type { AiError } from '@/ai/types';
import { editor } from '@/core/store';
import { useT } from '@/i18n';
import './ai.css';

export function openAiSettings(): void {
  editor().setUi({ dialog: 'ai-settings' });
}

export function AiErrorBox({ error, local, onClose }: { error: AiError; local?: boolean; onClose?(): void }) {
  const t = useT();
  const provider = local ? 'local' : getSettings().provider;
  const needsSettings = [
    'no-key',
    'invalid-key',
    'model-not-found',
    'permission',
    'billing',
    'cors',
  ].includes(error.kind);
  return (
    <div className="ps-ai-error" role="alert" data-testid="ai-error">
      <AlertTriangle size={16} aria-hidden="true" />
      <div className="ps-ai-error__body">
        <p>{t(errorMessageKey(error.kind, provider))}</p>
        {error.detail && <p className="ps-ai-error__detail">{error.detail}</p>}
        {needsSettings && !local && (
          <button type="button" className="ps-btn ps-ai-error__action" onClick={openAiSettings}>
            <Settings size={14} aria-hidden="true" />
            {t('ai.settings.open')}
          </button>
        )}
      </div>
      {onClose && (
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={t('ai.common.dismiss')}
          onClick={onClose}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function BusyRow({ label, onCancel }: { label: string; onCancel(): void }) {
  const t = useT();
  return (
    <div className="ps-ai-busy" role="status" aria-live="polite">
      <Loader2 size={16} className="ps-ai-spin" aria-hidden="true" />
      <span>{label}</span>
      <button type="button" className="ps-btn" onClick={onCancel} data-testid="ai-cancel">
        {t('ai.common.cancelRequest')}
      </button>
    </div>
  );
}

export function NoKeyHint() {
  const t = useT();
  return (
    <div className="ps-ai-hint">
      <p>{t('ai.common.noKey')}</p>
      <button type="button" className="ps-btn" onClick={openAiSettings}>
        <Settings size={14} aria-hidden="true" />
        {t('ai.settings.open')}
      </button>
    </div>
  );
}
