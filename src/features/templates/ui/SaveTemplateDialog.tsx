/** "Save as template": name, and which text / photo layers become slots (renamable, can be unchecked). */
import { useMemo, useState } from 'react';
import { Image as ImageIcon, Type } from 'lucide-react';
import { activeArtboard, editor, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { autoSlots, type SlotChoice } from '@/templates/user/model';
import { Dialog } from '@/ui/controls';
import { saveCurrentAsTemplate } from '../runtime';
import './templates.css';

export default function SaveTemplateDialog() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const initial = useMemo(() => autoSlots(doc, ab.id), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [slots, setSlots] = useState<SlotChoice[]>(initial);
  const [name, setName] = useState(() =>
    ab.name && !/\d+$/.test(ab.name) ? ab.name : t('templates.save.defaultName'),
  );
  const [saving, setSaving] = useState(false);
  const close = () => editor().setUi({ dialog: null });

  const update = (i: number, patch: Partial<SlotChoice>) =>
    setSlots((cur) => cur.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const save = async () => {
    setSaving(true);
    try {
      await saveCurrentAsTemplate(name, slots);
      editor().toast(t('templates.save.saved'), 'success');
      close();
    } catch (err) {
      console.warn('[templates] save failed', err);
      editor().toast(t('templates.save.failed'), 'error');
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={t('templates.save.title')}
      width={560}
      onClose={close}
      footer={
        <>
          <button type="button" className="ps-btn ps-btn--ghost" onClick={close}>
            {t('io.cancel')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            disabled={saving || !name.trim()}
            onClick={() => void save()}
            data-testid="tpl-save"
          >
            {t('templates.save.save')}
          </button>
        </>
      }
    >
      <div className="ps-tpl-form">
        <label className="ps-tpl-field">
          <span className="ps-tpl-field__label">{t('templates.save.name')}</span>
          <input
            className="ps-input"
            value={name}
            data-autofocus
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
          />
        </label>
        <div className="ps-tpl-field">
          <span className="ps-tpl-field__label">{t('templates.save.slots')}</span>
          <p className="ps-tpl-muted">{t('templates.save.slotsHint')}</p>
          {!slots.length && <p className="ps-tpl-empty">{t('templates.save.noSlots')}</p>}
          <ul className="ps-tpl-slots">
            {slots.map((s, i) => {
              const Icon = s.kind === 'text' ? Type : ImageIcon;
              return (
                <li key={s.layerId} className={`ps-tpl-slot${s.enabled ? '' : ' is-off'}`}>
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onChange={(e) => update(i, { enabled: e.target.checked })}
                    aria-label={s.label}
                  />
                  <Icon size={16} aria-hidden="true" className="ps-tpl-slot__icon" />
                  <input
                    className="ps-input ps-tpl-slot__label"
                    value={s.label}
                    disabled={!s.enabled}
                    onChange={(e) => update(i, { label: e.target.value })}
                    aria-label={
                      s.kind === 'text' ? t('templates.save.slotText') : t('templates.save.slotPhoto')
                    }
                  />
                  <span className="ps-tpl-slot__sample" title={s.sample}>
                    {s.sample}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
