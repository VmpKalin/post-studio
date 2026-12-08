import { useEffect, useState } from 'react';
import { Keyboard, Moon, MoreHorizontal, Sun } from 'lucide-react';
import { useEditor } from '@/core/store';
import { DEFAULT_HANDLE } from '@/core/doc';
import { availableLanguages, getLanguage, setLanguage, useT } from '@/i18n';
import { Popover, Select, Toggle, Tooltip, usePopover, withKeys } from '../controls';
import { setHandle } from '../commands';

const LANG_NAMES: Record<string, string> = { uk: 'Українська', en: 'English' };

function HandleInput() {
  const t = useT();
  const handle = useEditor((s) => s.doc.settings.handle);
  const [v, setV] = useState(handle);
  useEffect(() => setV(handle), [handle]);
  const commit = () => {
    const next = v.trim() || DEFAULT_HANDLE;
    if (next !== handle) setHandle(next);
    setV(next);
    useEditor.getState().seal();
  };
  return (
    <label className="ps-ui-field">
      <span className="ps-label">{t('ui.top.handle')}</span>
      <input
        className="ps-input"
        value={v}
        spellCheck={false}
        placeholder={DEFAULT_HANDLE}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
      <span className="ps-ui-top__hint">{t('ui.top.handleHint')}</span>
    </label>
  );
}

/** Settings menu: theme, view toggles, language, shortcuts, author handle. */
export function OverflowMenu() {
  const t = useT();
  const pop = usePopover();
  const ui = useEditor((s) => s.ui);
  const setUi = useEditor((s) => s.setUi);
  const langs = availableLanguages();
  const dark = ui.theme === 'dark';
  return (
    <>
      <Tooltip label={t('app.settings')}>
        <button
          ref={pop.anchor}
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={t('app.settings')}
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <MoreHorizontal size={18} />
        </button>
      </Tooltip>
      <Popover
        open={pop.open}
        onClose={pop.close}
        anchor={pop.anchor}
        placement="bottom-end"
        label={t('app.settings')}
        className="ps-ui-top__settings"
      >
        <button
          type="button"
          className="ps-ui-menu__item"
          onClick={() => setUi({ theme: dark ? 'light' : 'dark' })}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
          {dark ? t('app.themeLight') : t('app.themeDark')}
        </button>
        <button
          type="button"
          className="ps-ui-menu__item"
          onClick={() => {
            pop.close();
            setUi({ dialog: 'shortcuts' });
          }}
        >
          <Keyboard size={16} />
          {withKeys(t('app.shortcuts'), '?')}
        </button>
        <div className="ps-ui-menu__sep" />
        <div className="ps-ui-top__toggles">
          <Toggle
            label={t('ui.top.safeZones')}
            checked={ui.showSafeZones}
            onChange={(v) => setUi({ showSafeZones: v })}
          />
          <Toggle
            label={t('ui.top.snapping')}
            checked={ui.snapping}
            onChange={(v) => setUi({ snapping: v })}
          />
          <Toggle
            label={t('ui.top.rulers')}
            checked={ui.showRulers}
            onChange={(v) => setUi({ showRulers: v })}
          />
        </div>
        <div className="ps-ui-menu__sep" />
        <div className="ps-ui-top__fields">
          {langs.length > 1 && (
            <Select
              label={t('app.language')}
              showLabel
              value={getLanguage()}
              options={langs.map((l) => ({ value: l, label: LANG_NAMES[l] ?? l }))}
              onChange={(l) => void setLanguage(l)}
            />
          )}
          <HandleInput />
        </div>
      </Popover>
    </>
  );
}
