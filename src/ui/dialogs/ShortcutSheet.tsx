import { useMemo, useState } from 'react';
import { formatKeys, listShortcuts } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Dialog } from '../controls';
import './ShortcutSheet.css';

const GROUP_ORDER = [
  'shortcutGroups.general',
  'shortcutGroups.file',
  'shortcutGroups.edit',
  'shortcutGroups.tools',
  'shortcutGroups.layers',
  'shortcutGroups.view',
];

/** Cheat sheet of every registered shortcut, grouped, with a search filter. */
export default function ShortcutSheet() {
  const t = useT();
  const setUi = useEditor((s) => s.setUi);
  const [q, setQ] = useState('');

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const map = new Map<string, { id: string; label: string; keys: string[] }[]>();
    for (const sc of listShortcuts()) {
      const label = t(sc.labelKey);
      const keys = sc.keys.map(formatKeys);
      if (s && !label.toLowerCase().includes(s) && !keys.some((k) => k.toLowerCase().includes(s))) continue;
      const list = map.get(sc.groupKey) ?? [];
      list.push({ id: sc.id, label, keys });
      map.set(sc.groupKey, list);
    }
    const rank = (g: string) => {
      const i = GROUP_ORDER.indexOf(g);
      return i < 0 ? 99 : i;
    };
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [q, t]);

  return (
    <Dialog
      title={t('app.shortcuts')}
      onClose={() => setUi({ dialog: null })}
      width={640}
      className="ps-ui-keys"
    >
      <input
        className="ps-input ps-ui-keys__search"
        type="search"
        data-autofocus=""
        placeholder={t('ui.keys.search')}
        aria-label={t('ui.keys.search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {groups.length === 0 && <p className="ps-ui-keys__empty">{t('ui.keys.empty')}</p>}
      <div className="ps-ui-keys__groups">
        {groups.map(([g, items]) => (
          <section key={g} className="ps-ui-keys__group">
            <h3 className="ps-section__title">{t(g)}</h3>
            <dl>
              {items.map((it) => (
                <div key={it.id} className="ps-ui-keys__row">
                  <dt>{it.label}</dt>
                  <dd>
                    {it.keys.map((k, i) => (
                      <span key={k}>
                        {i > 0 && <span className="ps-ui-keys__or">{t('ui.keys.or')}</span>}
                        <kbd className="ps-kbd">{k}</kbd>
                      </span>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
