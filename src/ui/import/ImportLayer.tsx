/**
 * Import surface, mounted inside the canvas area:
 * - empty state (big drop target, file picker, open project link) when the document has no layers,
 * - window-wide drag-and-drop overlay for files,
 * - global paste of image files,
 * - progress indicator while many photos decode.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, ImagePlus, Upload } from 'lucide-react';
import { getArtboard } from '@/core/doc';
import { formatKeys } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { filesFromTransfer, importFiles, openFilePicker } from './importFlow';
import { useImportProgress } from './progress';
import './io.css';

const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');

function useWindowFileDrop(): boolean {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      depth.current = 0;
      setDragging(false);
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      void importFiles(filesFromTransfer(e.dataTransfer));
    };
    const reset = () => {
      depth.current = 0;
      setDragging(false);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', reset);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', reset);
      window.removeEventListener('blur', reset);
    };
  }, []);
  return dragging;
}

function usePasteImages(): void {
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const files = filesFromTransfer(e.clipboardData).filter(
        (f) => f.type.startsWith('image/') || /\.(heic|heif|avif)$/i.test(f.name),
      );
      // Non-file pastes (layers, text) are handled by other modules.
      if (!files.length) return;
      e.preventDefault();
      void importFiles(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
}

function EmptyState() {
  const t = useT();
  const setUi = useEditor((s) => s.setUi);
  return (
    <div className="ps-io-empty">
      <div className="ps-io-empty__card">
        <div className="ps-io-empty__icon" aria-hidden="true">
          <ImagePlus size={36} strokeWidth={1.6} />
        </div>
        <h2 className="ps-io-empty__title">{t('io.empty.title')}</h2>
        <p className="ps-io-empty__hint">{t('io.empty.hint', { paste: formatKeys('mod+v') })}</p>
        <button
          type="button"
          className="ps-btn ps-btn--primary ps-io-empty__pick"
          data-testid="import-pick"
          onClick={() => openFilePicker()}
        >
          <Upload size={16} aria-hidden="true" />
          {t('io.empty.pick')}
        </button>
        <p className="ps-io-empty__formats">{t('io.empty.formats')}</p>
        <button type="button" className="ps-io-link" onClick={() => setUi({ dialog: 'projects' })}>
          <FolderOpen size={14} aria-hidden="true" />
          {t('io.empty.openProject')}
        </button>
      </div>
    </div>
  );
}

function ProgressPill() {
  const t = useT();
  const { active, done, total } = useImportProgress();
  if (!active || total === 0) return null;
  const pct = Math.round((done / total) * 100);
  return (
    <div className="ps-io-progress" role="status" aria-live="polite">
      <span className="ps-io-progress__text">
        {total > 1 ? t('io.import.progress', { done, total }) : t('io.import.progressOne')}
      </span>
      <span className="ps-io-progress__bar" aria-hidden="true">
        <span style={{ width: `${Math.max(4, pct)}%` }} />
      </span>
    </div>
  );
}

export function ImportLayer() {
  const t = useT();
  const empty = useEditor(
    (s) =>
      Object.keys(s.doc.layers).length === 0 &&
      (getArtboard(s.doc, s.activeArtboardId)?.children.length ?? 0) === 0,
  );
  const dragging = useWindowFileDrop();
  usePasteImages();

  return (
    <>
      {empty && <EmptyState />}
      <ProgressPill />
      {dragging &&
        createPortal(
          <div className="ps-io-drop" aria-hidden="true">
            <div className="ps-io-drop__inner">
              <ImagePlus size={40} strokeWidth={1.6} />
              <span>{t('io.drop.title')}</span>
              <small>{t('io.drop.hint')}</small>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
