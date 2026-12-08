/** Export dialog: format, quality, scale, live preview and size estimate, download / zip / clipboard. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Clipboard, Download } from 'lucide-react';
import { activeArtboard, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { canCopyImages } from '@/export/clipboard';
import {
  downloadBlob,
  estimateExportBytes,
  exportAllZip,
  exportArtboardFile,
  renderPreview,
} from '@/export/export';
import { disposeCanvas } from '@/export/render';
import {
  computeExportSize,
  EXPORT_SCALES,
  formatBytes,
  SIZE_WARN_BYTES,
  zipFileName,
  type ExportFormat,
} from '@/export/sizing';
import { displayName } from '@/persistence/projects';
import { copyActiveArtboard } from '@/ui/import/shortcuts';
import { Modal } from '@/ui/import/Modal';

interface Settings {
  format: ExportFormat;
  quality: number;
  scale: number;
  which: 'current' | 'all';
}

const DEFAULTS: Settings = { format: 'png', quality: 0.9, scale: 1, which: 'current' };
const STORAGE_KEY = 'ps.export';

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Settings> | null;
    if (!raw) return DEFAULTS;
    return {
      format: raw.format === 'jpeg' || raw.format === 'webp' ? raw.format : 'png',
      quality: typeof raw.quality === 'number' ? Math.min(1, Math.max(0.3, raw.quality)) : DEFAULTS.quality,
      scale: EXPORT_SCALES.includes(raw.scale as (typeof EXPORT_SCALES)[number]) ? raw.scale! : 1,
      which: 'current',
    };
  } catch {
    return DEFAULTS;
  }
}

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'png', label: 'PNG' },
  { id: 'jpeg', label: 'JPEG' },
  { id: 'webp', label: 'WebP' },
];

const PREVIEW_SIDE = 224;

export default function ExportDialog() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const abId = useEditor((s) => s.activeArtboardId);
  const setUi = useEditor((s) => s.setUi);
  const toast = useEditor((s) => s.toast);
  const ab = useEditor((s) => activeArtboard(s));
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [estimate, setEstimate] = useState<number | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const close = () => setUi({ dialog: null });

  const { format, quality, scale, which } = settings;
  const size = useMemo(() => computeExportSize(ab, { scale }), [ab, scale]);
  const abIndex = doc.artboards.findIndex((a) => a.id === abId);
  const multi = doc.artboards.length > 1;
  const lossy = format !== 'png';

  const update = (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  // Live preview (proxy quality).
  useEffect(() => {
    let cancelled = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    void renderPreview(doc, abId, PREVIEW_SIDE * dpr)
      .then((src) => {
        const c = previewRef.current;
        if (cancelled || !c) return disposeCanvas(src);
        c.width = src.width;
        c.height = src.height;
        c.style.width = `${src.width / dpr}px`;
        c.style.height = `${src.height / dpr}px`;
        const ctx = c.getContext('2d');
        ctx?.clearRect(0, 0, c.width, c.height);
        ctx?.drawImage(src, 0, 0);
        disposeCanvas(src);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [doc, abId]);

  // Debounced trial encode for the size estimate.
  useEffect(() => {
    let cancelled = false;
    setEstimate(null);
    const timer = setTimeout(() => {
      estimateExportBytes(doc, abId, { format, quality, scale })
        .then((n) => !cancelled && setEstimate(n))
        .catch(() => undefined);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [doc, abId, format, quality, scale]);

  const download = async () => {
    if (busy) return;
    const opts = { format, quality, scale };
    try {
      if (which === 'all' && multi) {
        setBusy({ done: 0, total: doc.artboards.length });
        const zip = await exportAllZip(doc, opts, (done, total) => setBusy({ done, total }));
        downloadBlob(zip, zipFileName(displayName(doc.name)));
        toast(t('io.export.zipDone', { count: doc.artboards.length }), 'success');
      } else {
        setBusy({ done: 0, total: 1 });
        const f = await exportArtboardFile(doc, abId, opts);
        downloadBlob(f.blob, f.fileName);
        if (f.formatFallback) toast(t('io.export.formatFallback', { format: format.toUpperCase() }), 'info');
      }
      close();
    } catch (err) {
      console.warn('[export]', err);
      toast(t('io.export.failed'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title={t('io.export.title')}
      onClose={close}
      narrow
      footer={
        <>
          <button
            type="button"
            className="ps-btn"
            onClick={copyActiveArtboard}
            disabled={!canCopyImages() || !!busy}
            title={canCopyImages() ? undefined : t('io.export.copyUnsupported')}
          >
            <Clipboard size={16} aria-hidden="true" />
            {t('io.export.copy')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            data-autofocus
            data-testid="export-download"
            onClick={() => void download()}
            disabled={!!busy}
          >
            <Download size={16} aria-hidden="true" />
            {busy
              ? busy.total > 1
                ? t('io.export.busyMany', { done: busy.done, total: busy.total })
                : t('io.export.busy')
              : which === 'all' && multi
                ? t('io.export.downloadZip')
                : t('io.export.download')}
          </button>
        </>
      }
    >
      <div className="ps-io-export">
        <div className="ps-io-preview">
          <div className="ps-io-preview__frame">
            <canvas ref={previewRef} aria-label={t('io.export.preview')} role="img" />
          </div>
          <span className="ps-io-preview__caption">
            {ab.name} · {t('io.export.artboardOf', { index: abIndex + 1, total: doc.artboards.length })}
          </span>
        </div>

        <div className="ps-io-fields">
          <fieldset className="ps-io-field">
            <legend className="ps-label">{t('io.export.format')}</legend>
            <div className="ps-io-seg" role="group" aria-label={t('io.export.format')}>
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={format === f.id}
                  onClick={() => update({ format: f.id })}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="ps-io-size">{t(`io.export.formatHint.${format}`)}</span>
          </fieldset>

          {lossy && (
            <div className="ps-io-field">
              <label className="ps-label" htmlFor="ps-io-quality">
                {t('io.export.quality')}
              </label>
              <div className="ps-io-range">
                <input
                  id="ps-io-quality"
                  type="range"
                  min={0.3}
                  max={1}
                  step={0.01}
                  value={quality}
                  onChange={(e) => update({ quality: Number(e.target.value) })}
                />
                <output htmlFor="ps-io-quality">{Math.round(quality * 100)}%</output>
              </div>
            </div>
          )}

          <fieldset className="ps-io-field">
            <legend className="ps-label">{t('io.export.scale')}</legend>
            <div className="ps-io-seg" role="group" aria-label={t('io.export.scale')}>
              {EXPORT_SCALES.map((s) => (
                <button key={s} type="button" aria-pressed={scale === s} onClick={() => update({ scale: s })}>
                  {String(s).replace('.', ',')}x
                </button>
              ))}
            </div>
            <span className="ps-io-size">
              {size.width} x {size.height} px
              {size.clamped && <span className="ps-io-warn"> · {t('io.export.clamped', { max: 8192 })}</span>}
            </span>
          </fieldset>

          {multi && (
            <fieldset className="ps-io-field">
              <legend className="ps-label">{t('io.export.which')}</legend>
              <label className="ps-io-radio">
                <input
                  type="radio"
                  name="ps-io-which"
                  checked={which === 'current'}
                  onChange={() => update({ which: 'current' })}
                />
                {t('io.export.current')}
              </label>
              <label className="ps-io-radio">
                <input
                  type="radio"
                  name="ps-io-which"
                  checked={which === 'all'}
                  data-testid="export-which-all"
                  onChange={() => update({ which: 'all' })}
                />
                {t('io.export.all', { count: doc.artboards.length })}
              </label>
            </fieldset>
          )}

          <div className="ps-io-estimate" aria-live="polite">
            <span className="ps-label">
              {multi && which === 'all' ? t('io.export.estimateEach') : t('io.export.estimate')}
            </span>
            <strong>{estimate === null ? t('io.export.estimating') : `~${formatBytes(estimate)}`}</strong>
            {estimate !== null && estimate > SIZE_WARN_BYTES && (
              <span className="ps-io-warn">
                {t('io.export.tooBig', { limit: formatBytes(SIZE_WARN_BYTES) })}
                {format === 'png' ? ` ${t('io.export.tryJpeg')}` : ''}
              </span>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
