import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { FORMAT_PRESETS, type FormatPreset } from '@/core/formats';
import { activeArtboard, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Popover, usePopover } from '../controls';
import { formatLabel, resizeActiveArtboard } from '../commands';

export const PLATFORMS: FormatPreset['platform'][] = [
  'instagram',
  'linkedin',
  'youtube',
  'telegram',
  'threads',
];

export function presetsByPlatform(): { platform: FormatPreset['platform']; items: FormatPreset[] }[] {
  return PLATFORMS.map((platform) => ({
    platform,
    items: FORMAT_PRESETS.filter((f) => f.platform === platform),
  })).filter((g) => g.items.length > 0);
}

/** Custom width x height form used by the format picker and the add size menu. */
export function CustomSizeForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial: { width: number; height: number };
  submitLabel: string;
  onSubmit(w: number, h: number): void;
}) {
  const t = useT();
  const [w, setW] = useState(String(initial.width));
  const [h, setH] = useState(String(initial.height));
  const wn = parseInt(w, 10);
  const hn = parseInt(h, 10);
  const valid = wn >= 16 && hn >= 16 && wn <= 8192 && hn <= 8192;
  return (
    <form
      className="ps-ui-top__custom"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSubmit(wn, hn);
      }}
    >
      <div className="ps-ui-menu__label">{t('formats.custom')}</div>
      <div className="ps-row">
        <input
          className="ps-input"
          inputMode="numeric"
          aria-label={t('ui.top.width')}
          placeholder={t('ui.top.width')}
          value={w}
          onChange={(e) => setW(e.target.value.replace(/\D/g, ''))}
        />
        <span aria-hidden="true">×</span>
        <input
          className="ps-input"
          inputMode="numeric"
          aria-label={t('ui.top.height')}
          placeholder={t('ui.top.height')}
          value={h}
          onChange={(e) => setH(e.target.value.replace(/\D/g, ''))}
        />
        <button type="submit" className="ps-btn" disabled={!valid}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/** Format of the active artboard. Changing it scales the content to fit. */
export function FormatPicker() {
  const t = useT();
  const pop = usePopover();
  const ab = useEditor((s) => activeArtboard(s));
  return (
    <>
      <button
        ref={pop.anchor}
        type="button"
        className="ps-btn ps-btn--ghost ps-ui-top__format"
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        aria-label={`${t('ui.top.format')}: ${formatLabel(ab.formatId)}, ${ab.width} × ${ab.height}`}
        title={t('ui.top.format')}
        onClick={pop.toggle}
      >
        <span className="ps-ui-top__format-name">{formatLabel(ab.formatId)}</span>
        <span className="ps-ui-top__format-size">
          {ab.width} × {ab.height}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <Popover
        open={pop.open}
        onClose={pop.close}
        anchor={pop.anchor}
        label={t('ui.top.format')}
        className="ps-ui-top__menu"
      >
        {presetsByPlatform().map((g) => (
          <div key={g.platform} role="group" aria-label={t(`ui.platforms.${g.platform}`)}>
            <div className="ps-ui-menu__label">{t(`ui.platforms.${g.platform}`)}</div>
            {g.items.map((f) => {
              const active = ab.formatId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`ps-ui-menu__item ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    resizeActiveArtboard(f.width, f.height, f.id);
                    pop.close();
                  }}
                >
                  <span className="ps-ui-top__check">{active && <Check size={14} />}</span>
                  {t(f.labelKey)}
                  <span className="ps-ui-menu__meta">
                    {f.width} × {f.height}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
        <div className="ps-ui-menu__sep" />
        <CustomSizeForm
          initial={ab}
          submitLabel={t('ui.common.apply')}
          onSubmit={(w, h) => {
            resizeActiveArtboard(w, h, 'custom');
            pop.close();
          }}
        />
        <p className="ps-ui-top__hint">{t('ui.top.formatHint')}</p>
      </Popover>
    </>
  );
}
