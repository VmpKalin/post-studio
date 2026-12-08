/** Choose a preset for a layer and re-tune its params (duration, delay, easing, preset specific ones). */
import { Hourglass, MoveHorizontal, Play, Timer, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { getArtboard } from '@/core/doc';
import { editor, useEditor } from '@/core/store';
import type { Easing, Layer } from '@/core/types';
import { t as tt, useT } from '@/i18n';
import { EASINGS } from '@/animation/easing';
import { applyAnim, play, seek } from '@/animation/playback';
import {
  applyPreset,
  getPreset,
  presetParams,
  presetsFor,
  removeAnimation,
  type PresetId,
  type PresetParams,
} from '@/animation/presets';
import { setAnimUi } from '@/animation/state';
import { NumberField, Select, Slider, Toggle, sealHistory } from '@/ui/controls';

/** Label above a compact control. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ps-ui-field">
      <span className="ps-label">{label}</span>
      {children}
    </div>
  );
}

export function easingOptions(t: typeof tt) {
  return EASINGS.map((e) => ({ value: e, label: t(`animation.easings.${e}`) }));
}

/** Apply a preset with default params as one undo step and preview it from the start. */
export function choosePreset(layer: Layer, id: PresetId): void {
  sealHistory();
  const ok = applyAnim(tt('animation.panel.add'), (d) => {
    applyPreset(d, layer.id, id);
  });
  sealHistory();
  if (ok) {
    seek(0);
    play();
  }
}

export function PresetEditor({ layer, compact }: { layer: Layer; compact?: boolean }) {
  const t = useT();
  const ab = useEditor((s) => getArtboard(s.doc, layer.artboardId));
  const presets = presetsFor(layer);
  const def = getPreset(layer.anim?.preset?.id);
  const custom = !!layer.anim && !def;
  if (!ab) return null;
  const p = def ? presetParams(def, layer, ab) : null;

  const update = (patch: Partial<PresetParams>) => {
    if (!def) return;
    applyAnim(
      tt('animation.panel.add'),
      (d) => {
        applyPreset(d, layer.id, def.id, patch);
      },
      `anim:${layer.id}`,
    );
  };

  const options = [
    ...(custom ? [{ value: 'custom', label: t('animation.presets.custom') }] : []),
    ...(!layer.anim ? [{ value: '', label: t('animation.panel.choose') }] : []),
    ...presets.map((x) => ({ value: x.id as string, label: t(x.labelKey) })),
  ];
  const current = def?.id ?? (custom ? 'custom' : '');

  return (
    <div className={`ps-anim-preset${compact ? ' ps-anim-preset--compact' : ''}`}>
      <div className="ps-row">
        <Select
          label={t('animation.panel.add')}
          value={current}
          options={options}
          onChange={(v) => {
            if (v && v !== 'custom') choosePreset(layer, v as PresetId);
          }}
          className="ps-anim-preset__select"
        />
        {layer.anim && (
          <>
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              title={t('animation.panel.preview')}
              aria-label={t('animation.panel.preview')}
              onClick={() => {
                seek(0);
                play();
              }}
            >
              <Play size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              title={t('animation.panel.remove')}
              aria-label={t('animation.panel.remove')}
              onClick={() => {
                sealHistory();
                applyAnim(t('animation.panel.remove'), (d) => removeAnimation(d, layer.id));
                setAnimUi({ selectedKey: null });
              }}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      {def && p && (
        <>
          <div className="ps-row ps-anim-preset__nums">
            <Field label={t('animation.params.duration')}>
              <NumberField
                label={<Timer size={13} />}
                name={t('animation.params.duration')}
                value={p.duration}
                onChange={(v) => update({ duration: v })}
                scale={0.001}
                precision={2}
                step={0.1}
                min={0.05}
                max={60}
                unit={t('animation.units.s')}
              />
            </Field>
            <Field label={t('animation.params.delay')}>
              <NumberField
                label={<Hourglass size={13} />}
                name={t('animation.params.delay')}
                value={p.delay}
                onChange={(v) => update({ delay: v })}
                scale={0.001}
                precision={2}
                step={0.1}
                min={0}
                max={60}
                unit={t('animation.units.s')}
              />
            </Field>
          </div>
          <Select
            label={t('animation.params.easing')}
            showLabel
            value={p.easing}
            options={easingOptions(t)}
            onChange={(v: Easing) => update({ easing: v })}
          />
          {p.distance !== undefined && (
            <div className="ps-row">
              <Field label={t('animation.params.distance')}>
                <NumberField
                  label={<MoveHorizontal size={13} />}
                  name={t('animation.params.distance')}
                  value={p.distance}
                  onChange={(v) => update({ distance: v })}
                  min={0}
                  max={4000}
                  unit="px"
                />
              </Field>
              {p.fade !== undefined && (
                <Toggle
                  label={t('animation.params.fade')}
                  checked={p.fade}
                  onChange={(v) => update({ fade: v })}
                />
              )}
            </div>
          )}
          {p.zoom !== undefined && (
            <Slider
              label={t('animation.params.zoom')}
              value={p.zoom}
              min={1}
              max={1.6}
              step={0.01}
              defaultValue={1.15}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => update({ zoom: v })}
            />
          )}
        </>
      )}
    </div>
  );
}

/** Ids of layers on the active artboard that have keyframes. */
export function animatedLayerCount(): number {
  const s = editor();
  return Object.values(s.doc.layers).filter(
    (l) => l.artboardId === s.activeArtboardId && l.anim?.keyframes.length,
  ).length;
}
