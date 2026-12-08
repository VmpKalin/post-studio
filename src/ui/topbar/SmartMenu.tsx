import { Fragment } from 'react';
import { Sparkles } from 'lucide-react';
import { formatKeys } from '@/core/shortcuts';
import { listMenuItems, type MenuItemDef } from '@/plugins/registry';
import { useT } from '@/i18n';
import { Popover, Tooltip, usePopover } from '../controls';

const SECTIONS: MenuItemDef['section'][] = ['create', 'smart', 'ai', 'motion'];

/** Top bar menu with actions registered by features (registerMenuItem), grouped by section. */
export function SmartMenu() {
  const t = useT();
  const pop = usePopover();
  const items = listMenuItems();
  if (!items.length) return null;
  const groups = SECTIONS.map((s) => ({ s, list: items.filter((i) => i.section === s) })).filter(
    (g) => g.list.length > 0,
  );
  return (
    <>
      <Tooltip label={t('ui.smartMenu.label')}>
        <button
          ref={pop.anchor}
          type="button"
          className="ps-btn ps-btn--ghost"
          aria-label={t('ui.smartMenu.label')}
          aria-haspopup="menu"
          aria-expanded={pop.open}
          data-testid="smart-menu"
          onClick={pop.toggle}
        >
          <Sparkles size={17} />
          <span className="ps-ui-top__hide-sm">{t('ui.smartMenu.label')}</span>
        </button>
      </Tooltip>
      <Popover
        open={pop.open}
        onClose={pop.close}
        anchor={pop.anchor}
        placement="bottom-end"
        label={t('ui.smartMenu.label')}
        role="menu"
      >
        {groups.map((g, gi) => (
          <Fragment key={g.s}>
            {gi > 0 && <div className="ps-ui-menu__sep" />}
            <div className="ps-ui-menu__label">{t(`ui.smartMenu.sections.${g.s}`)}</div>
            {g.list.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  className="ps-ui-menu__item"
                  data-testid={`menu-${item.id}`}
                  onClick={() => {
                    pop.close();
                    item.run();
                  }}
                >
                  {Icon && <Icon size={16} aria-hidden="true" />}
                  {t(item.labelKey)}
                  {item.keys && <span className="ps-ui-menu__meta">{formatKeys(item.keys)}</span>}
                </button>
              );
            })}
          </Fragment>
        ))}
      </Popover>
    </>
  );
}
