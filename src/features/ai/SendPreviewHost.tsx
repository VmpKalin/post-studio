/** Renders the pending send preview: exact images (at the size sent), full prompt, destination, Send / Cancel. */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Send } from 'lucide-react';
import { dataUrl } from '@/ai/image';
import { formatBytes } from '@/smart/ml/models';
import { useT } from '@/i18n';
import { Modal } from '@/ui/import/Modal';
import { useSendPreview } from './sendPreview';
import './ai.css';

export default function SendPreviewHost() {
  const t = useT();
  const pending = useSendPreview((s) => s.pending);
  const background = useSendPreview((s) => s.background);

  // Escape cancels the send without closing the dialog underneath (the core Escape shortcut skips handled events).
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      pending.resolve(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pending]);

  if (!pending) {
    if (!background) return null;
    return createPortal(
      <div className="ps-ai-bgtask" role="status" aria-live="polite" data-testid="ai-bgtask">
        <Loader2 size={16} className="ps-ai-spin" aria-hidden="true" />
        <span>{background.label}</span>
        <button type="button" className="ps-btn" onClick={background.cancel} data-testid="ai-cancel">
          {t('ai.common.cancelRequest')}
        </button>
      </div>,
      document.body,
    );
  }
  const { request, destination, resolve } = pending;
  const totalBytes = request.images.reduce((n, i) => n + i.bytes, 0);

  return (
    <Modal
      title={t('ai.preview.title')}
      onClose={() => resolve(false)}
      footer={
        <>
          <button
            type="button"
            className="ps-btn"
            onClick={() => resolve(false)}
            data-testid="ai-preview-cancel"
          >
            {t('ai.preview.cancel')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            data-autofocus
            data-testid="ai-preview-send"
            onClick={() => resolve(true)}
          >
            <Send size={15} aria-hidden="true" />
            {t('ai.preview.send')}
          </button>
        </>
      }
    >
      <div className="ps-ai-preview" data-testid="ai-send-preview">
        <p className="ps-ai-preview__dest">
          {t('ai.preview.destination')}: <strong>{destination}</strong>
        </p>
        {request.images.length ? (
          <>
            <h3 className="ps-ai-preview__h">
              {t('ai.preview.images', { count: request.images.length, size: formatBytes(totalBytes) })}
            </h3>
            <ul className="ps-ai-preview__images">
              {request.images.map((img, i) => (
                <li key={i}>
                  <img src={dataUrl(img)} alt={img.label} width={img.width} height={img.height} />
                  <span>
                    {img.label}: {img.width} x {img.height} px, {formatBytes(img.bytes)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="ps-ai-preview__noimg">{t('ai.preview.noImages')}</p>
        )}
        <h3 className="ps-ai-preview__h">{t('ai.preview.system')}</h3>
        <pre className="ps-ai-preview__text">{request.system}</pre>
        <h3 className="ps-ai-preview__h">{t('ai.preview.prompt')}</h3>
        <pre className="ps-ai-preview__text" data-testid="ai-preview-prompt">
          {request.prompt}
        </pre>
        <details className="ps-ai-preview__schema">
          <summary>{t('ai.preview.schema')}</summary>
          <pre className="ps-ai-preview__text">{JSON.stringify(request.schema, null, 2)}</pre>
        </details>
        <p className="ps-ai-preview__note">{t('ai.preview.note')}</p>
      </div>
    </Modal>
  );
}
