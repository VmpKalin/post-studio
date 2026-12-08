import { lazy, Suspense, useEffect, useState } from 'react';
import { Ungroup } from 'lucide-react';
import type { ArrowHead, EffectLayer, GroupLayer, MaskLayer, ShapeLayer, StickerLayer } from '@/core/types';
import { useT } from '@/i18n';
import {
  ColorField,
  FillEditor,
  NumberField,
  Popover,
  Segmented,
  Select,
  Slider,
  Toggle,
  usePopover,
} from '../controls';
import { ungroupSelection } from '../commands';
import { setProps } from './edit';
import { ShadowEditor, StrokeEditor } from './editors';
import { Field, Section } from './Section';

const StickerPicker = lazy(() => import('../toolbar/StickerPicker'));

const isLineKind = (k: ShapeLayer['kind']) =>
  k === 'line' || k === 'arrow' || k === 'path' || k === 'highlighter';

export function ShapeProps({ layer }: { layer: ShapeLayer }) {
  const t = useT();
  const ids = [layer.id];
  const line = isLineKind(layer.kind);
  const heads: { value: ArrowHead; label: string }[] = [
    { value: 'none', label: t('ui.shape.headNone') },
    { value: 'triangle', label: t('ui.shape.headTriangle') },
    { value: 'open', label: t('ui.shape.headOpen') },
  ];
  return (
    <Section title={t(`ui.shape.kinds.${layer.kind}`)}>
      {!line && (
        <FillEditor
          label={t('ui.props.fill')}
          value={layer.fill}
          onChange={(f) => setProps(ids, { fill: f })}
        />
      )}
      <StrokeEditor
        label={line ? t('ui.shape.line') : t('ui.props.stroke')}
        value={layer.stroke}
        max={layer.kind === 'highlighter' ? 80 : 40}
        onChange={(v) => setProps(ids, { stroke: v })}
      />
      {layer.kind === 'rect' && (
        <Slider
          label={t('ui.props.cornerRadius')}
          value={layer.cornerRadius}
          min={0}
          max={Math.max(1, Math.round(Math.min(layer.transform.width, layer.transform.height) / 2))}
          defaultValue={0}
          format={(v) => `${Math.round(v)} px`}
          onChange={(v) => setProps(ids, { cornerRadius: v })}
        />
      )}
      {(layer.kind === 'line' || layer.kind === 'arrow') && (
        <div className="ps-row">
          <Select
            label={t('ui.shape.arrowStart')}
            showLabel
            value={layer.arrowStart}
            options={heads}
            onChange={(v) => setProps(ids, { arrowStart: v })}
          />
          <Select
            label={t('ui.shape.arrowEnd')}
            showLabel
            value={layer.arrowEnd}
            options={heads}
            onChange={(v) => setProps(ids, { arrowEnd: v })}
          />
        </div>
      )}
      {layer.kind === 'badge' && (
        <>
          <div className="ps-row">
            <NumberField
              label="#"
              name={t('ui.shape.badgeNumber')}
              value={layer.badgeNumber}
              min={0}
              max={999}
              onChange={(v) => setProps(ids, { badgeNumber: Math.round(v) })}
            />
          </div>
          <Field label={t('ui.shape.badgeText')}>
            <ColorField
              label={t('ui.shape.badgeText')}
              value={layer.badgeTextColor}
              onChange={(c) => setProps(ids, { badgeTextColor: c })}
            />
          </Field>
        </>
      )}
      <ShadowEditor value={layer.shadow} onChange={(v) => setProps(ids, { shadow: v })} />
    </Section>
  );
}

export function StickerProps({ layer }: { layer: StickerLayer }) {
  const t = useT();
  const ids = [layer.id];
  const pop = usePopover();
  return (
    <Section title={t('ui.sticker.title')}>
      <div className="ps-row">
        <span className="ps-ui-props__mono">{layer.iconId}</span>
        <button
          ref={pop.anchor}
          type="button"
          className="ps-btn"
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          {t('ui.sticker.change')}
        </button>
        <Popover
          open={pop.open}
          onClose={pop.close}
          anchor={pop.anchor}
          label={t('ui.stickers.title')}
          className="ps-ui-stickers__pop"
        >
          <Suspense fallback={null}>
            {pop.open && (
              <StickerPicker
                onDone={pop.close}
                onPick={(id) => setProps(ids, { iconId: id, name: id }, 'icon')}
              />
            )}
          </Suspense>
        </Popover>
      </div>
      <Field label={t('ui.props.color')}>
        <ColorField
          label={t('ui.sticker.color')}
          value={layer.color}
          onChange={(c) => setProps(ids, { color: c })}
        />
      </Field>
      <Slider
        label={t('ui.sticker.strokeWidth')}
        value={layer.strokeWidth}
        min={0.5}
        max={4}
        step={0.25}
        defaultValue={2}
        onChange={(v) => setProps(ids, { strokeWidth: v })}
      />
      <FillEditor
        label={t('ui.props.fill')}
        value={layer.fill}
        onChange={(f) => setProps(ids, { fill: f })}
      />
    </Section>
  );
}

export function EffectProps({ layer }: { layer: EffectLayer }) {
  const t = useT();
  const ids = [layer.id];
  return (
    <Section title={t('ui.effect.title')}>
      <Segmented
        label={t('ui.effect.kind')}
        value={layer.kind}
        options={[
          { value: 'blur', label: t('ui.effect.blur') },
          { value: 'pixelate', label: t('ui.effect.pixelate') },
          { value: 'redact', label: t('ui.effect.redact') },
        ]}
        onChange={(kind) =>
          setProps(
            ids,
            {
              kind,
              name: t(`ui.effect.${kind}`),
              amount: kind === 'blur' ? 16 : kind === 'pixelate' ? 14 : layer.amount,
            },
            'kind',
          )
        }
      />
      {layer.kind !== 'redact' ? (
        <Slider
          label={layer.kind === 'blur' ? t('ui.effect.blurAmount') : t('ui.effect.blockSize')}
          value={layer.amount}
          min={layer.kind === 'blur' ? 1 : 2}
          max={100}
          defaultValue={layer.kind === 'blur' ? 16 : 14}
          format={(v) => `${Math.round(v)} px`}
          onChange={(v) => setProps(ids, { amount: v })}
        />
      ) : (
        <Field label={t('ui.props.color')}>
          <ColorField
            label={t('ui.effect.color')}
            value={layer.color}
            onChange={(c) => setProps(ids, { color: c })}
          />
        </Field>
      )}
      <Segmented
        label={t('ui.props.shape')}
        value={layer.shape}
        options={[
          { value: 'rect', label: t('ui.props.rect') },
          { value: 'ellipse', label: t('ui.props.ellipse') },
        ]}
        onChange={(shape) => setProps(ids, { shape })}
      />
      {layer.shape === 'rect' && (
        <Slider
          label={t('ui.props.cornerRadius')}
          value={layer.cornerRadius}
          min={0}
          max={Math.max(1, Math.round(Math.min(layer.transform.width, layer.transform.height) / 2))}
          defaultValue={0}
          format={(v) => `${Math.round(v)} px`}
          onChange={(v) => setProps(ids, { cornerRadius: v })}
        />
      )}
    </Section>
  );
}

export function MaskProps({ layer }: { layer: MaskLayer }) {
  const t = useT();
  const ids = [layer.id];
  return (
    <Section title={t('ui.mask.title')}>
      <p className="ps-ui-props__note">{t('ui.mask.hint')}</p>
      <Segmented
        label={t('ui.props.shape')}
        value={layer.shape}
        options={[
          { value: 'rect', label: t('ui.props.rect') },
          { value: 'ellipse', label: t('ui.props.ellipse') },
          ...(layer.shape === 'path' ? [{ value: 'path' as const, label: t('ui.mask.path') }] : []),
        ]}
        onChange={(shape) => setProps(ids, { shape })}
      />
      {layer.shape === 'rect' && (
        <Slider
          label={t('ui.props.cornerRadius')}
          value={layer.cornerRadius}
          min={0}
          max={Math.max(1, Math.round(Math.min(layer.transform.width, layer.transform.height) / 2))}
          defaultValue={0}
          format={(v) => `${Math.round(v)} px`}
          onChange={(v) => setProps(ids, { cornerRadius: v })}
        />
      )}
      <Toggle
        label={t('ui.mask.invert')}
        checked={layer.invert}
        onChange={(invert) => setProps(ids, { invert })}
      />
    </Section>
  );
}

export function GroupProps({ layer }: { layer: GroupLayer }) {
  const t = useT();
  const [name, setName] = useState(layer.name);
  useEffect(() => setName(layer.name), [layer.name]);
  return (
    <Section title={t('ui.group.title')}>
      <label className="ps-ui-field">
        <span className="ps-label">{t('ui.group.name')}</span>
        <input
          className="ps-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() =>
            name.trim() && name !== layer.name && setProps([layer.id], { name: name.trim() }, 'name')
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      </label>
      <p className="ps-ui-props__note">{t('ui.group.count', { count: layer.children.length })}</p>
      <button type="button" className="ps-btn ps-ui-props__wide" onClick={ungroupSelection}>
        <Ungroup size={15} />
        {t('ui.layers.ungroup')}
      </button>
    </Section>
  );
}
