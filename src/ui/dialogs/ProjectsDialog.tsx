/** Projects dialog: open, create, rename, duplicate, export / import `.poststudio`, delete. */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileUp,
  FolderOpen,
  ImageOff,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { downloadBlob } from '@/export/export';
import {
  createProject,
  deleteProject,
  displayName,
  duplicateProject,
  exportProjectFile,
  listProjects,
  openProject,
  renameProject,
  revokeSummaries,
  type ProjectSummary,
} from '@/persistence/projects';
import { isPersistenceAvailable } from '@/persistence/session';
import { importProject } from '@/ui/import/importFlow';
import { Modal } from '@/ui/import/Modal';

const yearFmt = new Intl.DateTimeFormat('uk', { day: 'numeric', month: 'short', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('uk', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(ts: number): string {
  const d = new Date(ts);
  return d.getFullYear() === new Date().getFullYear() ? dayFmt.format(d) : yearFmt.format(d);
}

type CardMode = 'idle' | 'menu' | 'rename' | 'confirm-delete';

interface CardProps {
  p: ProjectSummary;
  onOpen(id: string): void;
  onChanged(): void;
}

function ProjectCard({ p, onOpen, onChanged }: CardProps) {
  const t = useT();
  const toast = useEditor((s) => s.toast);
  const [mode, setMode] = useState<CardMode>('idle');
  const [name, setName] = useState(displayName(p.name));
  const menuRef = useRef<HTMLDivElement>(null);
  const shown = displayName(p.name);

  useEffect(() => {
    if (mode !== 'menu') return;
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMode('idle');
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [mode]);

  const run = async (fn: () => Promise<unknown>, errorKey: string) => {
    setMode('idle');
    try {
      await fn();
    } catch (err) {
      console.warn('[projects]', err);
      toast(t(errorKey), 'error');
    }
  };

  const commitRename = () => {
    const next = name.trim();
    setMode('idle');
    if (!next || next === shown) return;
    void run(async () => {
      await renameProject(p.id, next);
      onChanged();
    }, 'io.errors.saveFailed');
  };

  return (
    <li className={`ps-io-card${p.isCurrent ? ' ps-io-card--current' : ''}`}>
      <button
        type="button"
        className="ps-io-card__thumb"
        onClick={() => onOpen(p.id)}
        aria-label={t('io.projects.openNamed', { name: shown })}
      >
        {p.thumbUrl ? (
          <img src={p.thumbUrl} alt="" draggable={false} />
        ) : (
          <ImageOff size={28} aria-hidden="true" />
        )}
      </button>

      {mode === 'confirm-delete' ? (
        <div className="ps-io-card__confirm" role="alertdialog" aria-label={t('io.projects.deleteTitle')}>
          <span>{t('io.projects.deleteConfirm', { name: shown })}</span>
          <div className="ps-row">
            <button
              type="button"
              className="ps-btn ps-btn--danger"
              data-autofocus
              onClick={() =>
                void run(async () => {
                  await deleteProject(p.id);
                  onChanged();
                }, 'io.errors.deleteFailed')
              }
            >
              {t('io.projects.delete')}
            </button>
            <button type="button" className="ps-btn" onClick={() => setMode('idle')}>
              {t('io.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="ps-io-card__meta">
          <div className="ps-io-card__text">
            {mode === 'rename' ? (
              <input
                className="ps-input ps-io-card__rename"
                value={name}
                autoFocus
                maxLength={120}
                aria-label={t('io.projects.rename')}
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => e.target.select()}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setName(shown);
                    setMode('idle');
                  }
                }}
              />
            ) : (
              <>
                <span className="ps-io-card__name" title={shown}>
                  {shown}
                  {p.isCurrent && <span className="ps-io-card__badge">{t('io.projects.current')}</span>}
                </span>
                <span className="ps-io-card__date">
                  {t('io.projects.updated', { date: formatDate(p.updatedAt) })} ·{' '}
                  {t('io.projects.artboards', { count: p.artboardCount })}
                </span>
              </>
            )}
          </div>
          <div className="ps-io-menu" ref={menuRef}>
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              aria-haspopup="menu"
              aria-expanded={mode === 'menu'}
              aria-label={t('io.projects.actions')}
              title={t('io.projects.actions')}
              onClick={() => setMode(mode === 'menu' ? 'idle' : 'menu')}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </button>
            {mode === 'menu' && (
              <ul className="ps-io-menu__list" role="menu">
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-io-menu__item"
                    onClick={() => onOpen(p.id)}
                  >
                    <FolderOpen size={16} aria-hidden="true" />
                    {t('io.projects.open')}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-io-menu__item"
                    onClick={() => {
                      setName(shown);
                      setMode('rename');
                    }}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    {t('io.projects.rename')}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-io-menu__item"
                    onClick={() =>
                      void run(async () => {
                        await duplicateProject(p.id);
                        toast(t('io.projects.duplicated'), 'success');
                        onChanged();
                      }, 'io.errors.duplicateFailed')
                    }
                  >
                    <Copy size={16} aria-hidden="true" />
                    {t('io.projects.duplicate')}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-io-menu__item"
                    onClick={() =>
                      void run(async () => {
                        const f = await exportProjectFile(p.id);
                        downloadBlob(f.blob, f.fileName);
                      }, 'io.errors.archiveExportFailed')
                    }
                  >
                    <Download size={16} aria-hidden="true" />
                    {t('io.projects.exportFile')}
                  </button>
                </li>
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    className="ps-io-menu__item ps-io-menu__item--danger"
                    onClick={() => setMode('confirm-delete')}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    {t('io.projects.delete')}
                  </button>
                </li>
              </ul>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export default function ProjectsDialog() {
  const t = useT();
  const setUi = useEditor((s) => s.setUi);
  const toast = useEditor((s) => s.toast);
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const available = isPersistenceAvailable();
  const close = useCallback(() => setUi({ dialog: null }), [setUi]);

  const reload = useCallback(() => {
    void listProjects()
      .then((next) =>
        setList((prev) => {
          if (prev) revokeSummaries(prev);
          return next;
        }),
      )
      .catch((err: unknown) => {
        console.warn('[projects]', err);
        setList([]);
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  // Revoke thumbnail URLs when the list is replaced or the dialog closes.
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  }, [list]);
  useEffect(
    () => () => {
      if (listRef.current) revokeSummaries(listRef.current);
    },
    [],
  );

  const open = async (id: string) => {
    try {
      const ok = await openProject(id);
      if (!ok) throw new Error('open failed');
      close();
    } catch (err) {
      console.warn('[projects]', err);
      toast(t('io.errors.openFailed'), 'error');
    }
  };

  const create = async () => {
    try {
      await createProject();
      close();
    } catch (err) {
      console.warn('[projects]', err);
      toast(t('io.errors.saveFailed'), 'error');
    }
  };

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    await importProject(file);
    close();
  };

  return (
    <Modal
      title={t('io.projects.title')}
      onClose={close}
      actions={
        <>
          <button
            type="button"
            className="ps-btn"
            onClick={() => fileRef.current?.click()}
            disabled={!available}
          >
            <FileUp size={16} aria-hidden="true" />
            {t('io.projects.importFile')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            data-autofocus
            onClick={() => void create()}
          >
            <Plus size={16} aria-hidden="true" />
            {t('io.projects.new')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".poststudio,application/zip"
            className="ps-visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void onImportFile(f);
            }}
          />
        </>
      }
    >
      {!available ? (
        <div className="ps-io-blank">
          <strong>{t('io.projects.unavailableTitle')}</strong>
          <span>{t('io.errors.storageUnavailable')}</span>
        </div>
      ) : list === null ? (
        <div className="ps-io-blank" role="status">
          {t('io.projects.loading')}
        </div>
      ) : list.length === 0 ? (
        <div className="ps-io-blank">
          <strong>{t('io.projects.emptyTitle')}</strong>
          <span>{t('io.projects.emptyHint')}</span>
        </div>
      ) : (
        <ul className="ps-io-grid">
          {list.map((p) => (
            <ProjectCard key={p.id} p={p} onOpen={(id) => void open(id)} onChanged={reload} />
          ))}
        </ul>
      )}
    </Modal>
  );
}
