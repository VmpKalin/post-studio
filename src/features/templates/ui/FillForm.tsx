/** The "fill the content" form: template options plus one field per slot (text, code, photo). */
import { useRef } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { getAssetBlob } from '@/core/assets';
import type { AssetMeta } from '@/core/types';
import { useT } from '@/i18n';
import { detectLanguage } from '@/templates/code/highlight';
import { languageInfo } from '@/templates/code/languages';
import type { OptionValue, SlotSpec, TemplateSpec } from '@/templates/types';
import { IMAGE_ACCEPT } from '@/ui/import/importFlow';
import { Select, Toggle } from '@/ui/controls';
import { useObjectUrl } from './hooks';

export interface FillFormProps {
  spec: TemplateSpec;
  options: Record<string, OptionValue>;
  onOption(key: string, value: OptionValue): void;
  text: Record<string, string>;
  onText(key: string, value: string): void;
  photos: Record<string, AssetMeta>;
  onPhoto(key: string, file: File | null): void;
  /** Slot keys not to show (batch mode feeds them from elsewhere). */
  hide?: Set<string>;
  /** Photo slot currently decoding. */
  busyPhoto?: string | null;
}

export function slotLabel(
  t: (k: string, p?: Record<string, string | number>) => string,
  s: SlotSpec,
): string {
  return s.label ?? (s.labelKey ? t(s.labelKey) : s.key);
}

function PhotoThumb({ meta }: { meta: AssetMeta }) {
  const url = useObjectUrl(getAssetBlob(meta.id));
  return url ? (
    <img className="ps-tpl-photo__thumb" src={url} alt="" />
  ) : (
    <span className="ps-tpl-photo__thumb" />
  );
}

function PhotoField({
  slot,
  label,
  meta,
  busy,
  onPick,
}: {
  slot: SlotSpec;
  label: string;
  meta: AssetMeta | undefined;
  busy: boolean;
  onPick(file: File | null): void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="ps-tpl-field">
      <span className="ps-tpl-field__label">{label}</span>
      <div className="ps-tpl-photo">
        {meta ? (
          <PhotoThumb meta={meta} />
        ) : (
          <span className="ps-tpl-photo__thumb ps-tpl-photo__thumb--empty" />
        )}
        <button
          type="button"
          className="ps-btn"
          disabled={busy}
          onClick={() => input.current?.click()}
          data-testid={`tpl-photo-${slot.key}`}
        >
          <ImagePlus size={16} aria-hidden="true" />
          {meta ? t('templates.gallery.changePhoto') : t('templates.gallery.pickPhoto')}
        </button>
        {meta && (
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            aria-label={t('templates.gallery.removePhoto')}
            title={t('templates.gallery.removePhoto')}
            onClick={() => onPick(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept={IMAGE_ACCEPT}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onPick(f);
          }}
        />
      </div>
    </div>
  );
}

export function FillForm({
  spec,
  options,
  onOption,
  text,
  onText,
  photos,
  onPhoto,
  hide,
  busyPhoto,
}: FillFormProps) {
  const t = useT();
  const slots = spec.slots(options).filter((s) => !hide?.has(s.key));
  const langOption = options.language;
  return (
    <div className="ps-tpl-form">
      {(spec.options ?? []).map((o) => {
        const label = t(o.labelKey);
        if (o.type === 'toggle')
          return (
            <div key={o.key} className="ps-tpl-field ps-tpl-field--row">
              <Toggle label={label} checked={options[o.key] === true} onChange={(v) => onOption(o.key, v)} />
            </div>
          );
        if (o.type === 'number')
          return (
            <label key={o.key} className="ps-tpl-field">
              <span className="ps-tpl-field__label">{label}</span>
              <input
                className="ps-input"
                type="number"
                min={o.min}
                max={o.max}
                value={Number(options[o.key])}
                onChange={(e) => onOption(o.key, Number(e.target.value))}
              />
            </label>
          );
        return (
          <label key={o.key} className="ps-tpl-field">
            <span className="ps-tpl-field__label">{label}</span>
            <Select
              label={label}
              value={String(options[o.key])}
              options={(o.choices ?? []).map((c) => ({
                value: c.value,
                label: c.label ?? (c.labelKey ? t(c.labelKey) : c.value),
              }))}
              onChange={(v) => onOption(o.key, v)}
            />
          </label>
        );
      })}
      {slots.map((s) => {
        const label = slotLabel(t, s);
        if (s.kind === 'photo')
          return (
            <PhotoField
              key={s.key}
              slot={s}
              label={label}
              meta={photos[s.key]}
              busy={busyPhoto === s.key}
              onPick={(f) => onPhoto(s.key, f)}
            />
          );
        const value = text[s.key] ?? '';
        return (
          <label key={s.key} className="ps-tpl-field">
            <span className="ps-tpl-field__label">{label}</span>
            {s.multiline || s.code ? (
              <textarea
                className={`ps-input ps-tpl-textarea${s.code ? ' ps-tpl-textarea--code' : ''}`}
                value={value}
                rows={s.code ? 10 : 3}
                spellCheck={!s.code}
                onChange={(e) => onText(s.key, e.target.value)}
                data-testid={`tpl-text-${s.key}`}
              />
            ) : (
              <input
                className="ps-input"
                value={value}
                onChange={(e) => onText(s.key, e.target.value)}
                data-testid={`tpl-text-${s.key}`}
              />
            )}
            {s.code && (langOption === undefined || langOption === 'auto') && value.trim() && (
              <span className="ps-tpl-field__hint">
                {t('templates.gallery.detected', { name: languageInfo(detectLanguage(value)).label })}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
