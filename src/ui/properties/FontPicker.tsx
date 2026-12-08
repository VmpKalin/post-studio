import { ChevronDown } from 'lucide-react';
import { FONT_FAMILIES, fontCss } from '@/core/fonts';
import { useT } from '@/i18n';
import { Popover, usePopover } from '../controls';

/** Font family list with each name previewed in its own font. */
export function FontPicker({ value, onChange }: { value: string; onChange(id: string): void }) {
  const t = useT();
  const pop = usePopover();
  const cur = FONT_FAMILIES.find((f) => f.id === value);
  return (
    <>
      <button
        ref={pop.anchor}
        type="button"
        className="ps-select ps-ui-props__font"
        aria-haspopup="menu"
        aria-expanded={pop.open}
        aria-label={`${t('ui.text.font')}: ${cur?.label ?? value}`}
        style={{ fontFamily: fontCss(value) }}
        onClick={pop.toggle}
      >
        <span>{cur?.label ?? value}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} label={t('ui.text.font')} role="menu">
        {FONT_FAMILIES.map((f) => (
          <button
            key={f.id}
            type="button"
            role="menuitemradio"
            aria-checked={f.id === value}
            className="ps-ui-menu__item ps-ui-props__font-item"
            style={{ fontFamily: fontCss(f.id) }}
            onClick={() => {
              onChange(f.id);
              pop.close();
            }}
          >
            {f.label}
            <span className="ps-ui-menu__meta">Аа Бб 123</span>
          </button>
        ))}
      </Popover>
    </>
  );
}
