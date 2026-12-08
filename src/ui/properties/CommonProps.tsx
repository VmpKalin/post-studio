import { useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  FlipHorizontal2,
  FlipVertical2,
  Link2,
  Link2Off,
} from 'lucide-react';
import { layerBounds } from '@/core/doc';
import { activeArtboard, useEditor } from '@/core/store';
import type { BlendMode, Layer } from '@/core/types';
import { useT } from '@/i18n';
import { NumberField, Segmented, Select, Slider } from '../controls';
import type { AlignMode } from './align';
import { align, common, distribute, flip, setPosition, setProps, setRotation, setSize } from './edit';
import { Section } from './Section';

export const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];

const ALIGN_BUTTONS: { mode: AlignMode; icon: typeof AlignStartVertical }[] = [
  { mode: 'left', icon: AlignStartVertical },
  { mode: 'center', icon: AlignCenterVertical },
  { mode: 'right', icon: AlignEndVertical },
  { mode: 'top', icon: AlignStartHorizontal },
  { mode: 'middle', icon: AlignCenterHorizontal },
  { mode: 'bottom', icon: AlignEndHorizontal },
];

/** Position, size, rotation, flip, opacity, blend mode, align / distribute. Works for one or many layers. */
export function CommonProps({ layers }: { layers: Layer[] }) {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const [lockAspect, setLockAspect] = useState(true);
  const [toSelection, setToSelection] = useState<'artboard' | 'selection'>('artboard');
  const ids = layers.map((l) => l.id);
  const multi = layers.length > 1;
  const single = layers.length === 1 ? layers[0]! : null;
  const isGroup = single?.type === 'group';
  const anyGroup = layers.some((l) => l.type === 'group');

  const box = (l: Layer) => (l.type === 'group' ? (layerBounds(doc, l.id) ?? l.transform) : l.transform);
  const x = common(layers, (l) => Math.round(box(l).x));
  const y = common(layers, (l) => Math.round(box(l).y));
  const w = single ? box(single).width : null;
  const h = single ? box(single).height : null;
  const rot = common(layers, (l) => l.transform.rotation);
  const opacity = common(layers, (l) => l.opacity);
  const blend = common(layers, (l) => l.blendMode);

  const resize = (nw: number | null, nh: number | null) => {
    if (!single || w === null || h === null) return;
    let W = nw ?? w;
    let H = nh ?? h;
    if (lockAspect && w > 0 && h > 0) {
      if (nw !== null) H = (nw / w) * h;
      else if (nh !== null) W = (nh / h) * w;
    }
    setSize(ids, W, H);
  };

  return (
    <>
      <Section title={t('ui.props.layout')}>
        <div className="ps-row">
          <NumberField label="X" name="X" value={x} onChange={(v) => setPosition(ids, 'x', v)} />
          <NumberField label="Y" name="Y" value={y} onChange={(v) => setPosition(ids, 'y', v)} />
        </div>
        {single && (
          <div className="ps-row">
            <NumberField
              label="W"
              name={t('ui.props.width')}
              value={w}
              min={1}
              onChange={(v) => resize(v, null)}
            />
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon ps-ui-props__lock"
              aria-pressed={lockAspect}
              aria-label={t('ui.props.lockAspect')}
              title={t('ui.props.lockAspect')}
              onClick={() => setLockAspect((v) => !v)}
            >
              {lockAspect ? <Link2 size={14} /> : <Link2Off size={14} />}
            </button>
            <NumberField
              label="H"
              name={t('ui.props.height')}
              value={h}
              min={1}
              onChange={(v) => resize(null, v)}
            />
          </div>
        )}
        <div className="ps-row">
          <NumberField
            label="°"
            name={t('ui.props.rotation')}
            value={rot}
            step={1}
            precision={1}
            disabled={anyGroup}
            onChange={(v) => setRotation(ids, v)}
          />
          <div className="ps-ui-props__btns">
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              aria-label={t('ui.props.flipH')}
              title={t('ui.props.flipH')}
              onClick={() => flip(ids, 'x')}
            >
              <FlipHorizontal2 size={16} />
            </button>
            <button
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              aria-label={t('ui.props.flipV')}
              title={t('ui.props.flipV')}
              onClick={() => flip(ids, 'y')}
            >
              <FlipVertical2 size={16} />
            </button>
          </div>
        </div>
        {multi && (
          <div className="ps-row">
            <Segmented<'artboard' | 'selection'>
              label={t('ui.props.alignTo')}
              value={toSelection}
              options={[
                { value: 'artboard', label: t('ui.props.alignArtboard') },
                { value: 'selection', label: t('ui.props.alignSelection') },
              ]}
              onChange={setToSelection}
            />
          </div>
        )}
        <div className="ps-row ps-ui-props__align" role="group" aria-label={t('ui.props.align')}>
          {ALIGN_BUTTONS.map(({ mode, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              className="ps-btn ps-btn--ghost ps-btn--icon"
              aria-label={t(`ui.props.alignModes.${mode}`)}
              title={t(`ui.props.alignModes.${mode}`)}
              onClick={() => align(ids, mode, ab, multi && toSelection === 'selection')}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        {layers.length > 2 && (
          <div className="ps-row ps-ui-props__align" role="group" aria-label={t('ui.props.distribute')}>
            <button type="button" className="ps-btn ps-btn--ghost" onClick={() => distribute(ids, 'x')}>
              <AlignHorizontalDistributeCenter size={16} />
              {t('ui.props.distributeH')}
            </button>
            <button type="button" className="ps-btn ps-btn--ghost" onClick={() => distribute(ids, 'y')}>
              <AlignVerticalDistributeCenter size={16} />
              {t('ui.props.distributeV')}
            </button>
          </div>
        )}
        {isGroup && <p className="ps-ui-props__note">{t('ui.props.groupRotateNote')}</p>}
      </Section>

      <Section title={t('ui.props.appearance')}>
        <Slider
          label={t('ui.props.opacity')}
          value={opacity ?? 1}
          min={0}
          max={1}
          step={0.01}
          defaultValue={1}
          format={(v) => (opacity === null ? '—' : `${Math.round(v * 100)}%`)}
          onChange={(v) => setProps(ids, { opacity: v })}
        />
        <div className="ps-row">
          <Select
            label={t('ui.props.blendMode')}
            showLabel
            value={blend}
            options={BLEND_MODES.map((m) => ({ value: m, label: t(`ui.blend.${m}`) }))}
            onChange={(v) => setProps(ids, { blendMode: v })}
          />
        </div>
      </Section>
    </>
  );
}
