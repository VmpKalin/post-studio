import { Download } from 'lucide-react';
import { useT } from '@/i18n';
import { Modal } from '@/ui/import/Modal';
import { formatBytes, useModelConsent } from './models';

/** Renders the one-time "download this model?" prompt requested by ensureModelConsent. */
export function ModelConsentHost() {
  const t = useT();
  const pending = useModelConsent((s) => s.pending);
  if (!pending) return null;
  const { spec, resolve } = pending;
  return (
    <Modal
      title={t('ml.consent.title', { name: t(spec.labelKey) })}
      onClose={() => resolve(false)}
      narrow
      footer={
        <>
          <button type="button" className="ps-btn" onClick={() => resolve(false)}>
            {t('ml.consent.cancel')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            data-autofocus
            data-testid="model-consent-accept"
            onClick={() => resolve(true)}
          >
            <Download size={16} aria-hidden="true" />
            {t('ml.consent.download', { size: formatBytes(spec.bytes) })}
          </button>
        </>
      }
    >
      {spec.purposeKey && <p>{t(spec.purposeKey)}</p>}
      <p>{t('ml.consent.body', { size: formatBytes(spec.bytes) })}</p>
    </Modal>
  );
}
