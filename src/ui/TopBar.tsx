import { useEffect, useState } from 'react';
import { Download, FolderOpen, Redo2, Undo2 } from 'lucide-react';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Tooltip, withKeys } from './controls';
import { renameDocument } from './commands';
import { registerUiShortcuts } from './shortcuts';
import { FormatPicker } from './topbar/FormatPicker';
import { AddSizeMenu } from './topbar/AddSizeMenu';
import { OverflowMenu } from './topbar/OverflowMenu';
import { SmartMenu } from './topbar/SmartMenu';
import './TopBar.css';

registerUiShortcuts();

function AppMark() {
  return (
    <div className="ps-ui-top__mark" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
        <rect x="2.5" y="2.5" width="19" height="19" rx="5" stroke="currentColor" strokeWidth="2" />
        <rect x="7" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
        <path d="M7 17.5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="ps-ui-top__brand">PostStudio</span>
    </div>
  );
}

function ProjectName() {
  const t = useT();
  const name = useEditor((s) => s.doc.name);
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  const commit = () => {
    if (value.trim() !== name) renameDocument(value);
    else setValue(name);
  };
  return (
    <input
      className="ps-ui-top__name"
      aria-label={t('ui.top.projectName')}
      title={t('ui.top.projectName')}
      value={value}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setValue(name);
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

function UndoRedo() {
  const t = useT();
  useEditor((s) => s.historyVersion);
  const history = useEditor((s) => s.history);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  return (
    <div className="ps-ui-top__group">
      <Tooltip label={t('app.undo')} keys="mod+z">
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={withKeys(t('app.undo'), 'mod+z')}
          disabled={!history.canUndo}
          onClick={undo}
        >
          <Undo2 size={17} />
        </button>
      </Tooltip>
      <Tooltip label={t('app.redo')} keys="shift+mod+z">
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={withKeys(t('app.redo'), 'shift+mod+z')}
          disabled={!history.canRedo}
          onClick={redo}
        >
          <Redo2 size={17} />
        </button>
      </Tooltip>
    </div>
  );
}

export function TopBar() {
  const t = useT();
  const setUi = useEditor((s) => s.setUi);
  return (
    <div className="ps-ui-top">
      <AppMark />
      <ProjectName />
      <div className="ps-ui-top__group ps-ui-top__formats">
        <FormatPicker />
        <AddSizeMenu />
      </div>
      <div className="ps-ui-top__spacer" />
      <UndoRedo />
      <SmartMenu />
      <Tooltip label={t('app.projects')}>
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-ui-top__projects"
          aria-label={t('app.projects')}
          onClick={() => setUi({ dialog: 'projects' })}
        >
          <FolderOpen size={17} />
          <span className="ps-ui-top__hide-sm">{t('app.projects')}</span>
        </button>
      </Tooltip>
      <Tooltip label={t('app.export')} keys="mod+e">
        <button
          type="button"
          className="ps-btn ps-btn--primary"
          aria-label={withKeys(t('app.export'), 'mod+e')}
          onClick={() => setUi({ dialog: 'export' })}
        >
          <Download size={16} />
          <span className="ps-ui-top__hide-xs">{t('app.export')}</span>
        </button>
      </Tooltip>
      <OverflowMenu />
    </div>
  );
}
