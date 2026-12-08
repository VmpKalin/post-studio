import { CopyPlus } from 'lucide-react';
import { activeArtboard } from '@/core/store';
import { useT } from '@/i18n';
import { Popover, Tooltip, usePopover } from '../controls';
import { addSizeFromActive } from '../commands';
import { CustomSizeForm, presetsByPlatform } from './FormatPicker';

/** Duplicate the active artboard into another format (linked layers). */
export function AddSizeMenu() {
  const t = useT();
  const pop = usePopover();
  return (
    <>
      <Tooltip label={t('ui.top.addSize')}>
        <button
          ref={pop.anchor}
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={t('ui.top.addSize')}
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <CopyPlus size={17} />
        </button>
      </Tooltip>
      <Popover
        open={pop.open}
        onClose={pop.close}
        anchor={pop.anchor}
        label={t('ui.top.addSize')}
        className="ps-ui-top__menu"
      >
        <p className="ps-ui-top__hint ps-ui-top__hint--top">{t('ui.top.addSizeHint')}</p>
        {presetsByPlatform().map((g) => (
          <div key={g.platform} role="group" aria-label={t(`ui.platforms.${g.platform}`)}>
            <div className="ps-ui-menu__label">{t(`ui.platforms.${g.platform}`)}</div>
            {g.items.map((f) => (
              <button
                key={f.id}
                type="button"
                className="ps-ui-menu__item"
                onClick={() => {
                  addSizeFromActive(f);
                  pop.close();
                }}
              >
                {t(f.labelKey)}
                <span className="ps-ui-menu__meta">
                  {f.width} × {f.height}
                </span>
              </button>
            ))}
          </div>
        ))}
        <div className="ps-ui-menu__sep" />
        <CustomSizeForm
          initial={activeArtboard()}
          submitLabel={t('ui.common.add')}
          onSubmit={(width, height) => {
            addSizeFromActive({ id: 'custom', width, height });
            pop.close();
          }}
        />
      </Popover>
    </>
  );
}
