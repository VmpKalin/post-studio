import { useEffect, useRef, useState } from 'react';
import {
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
} from 'lucide-react';
import { FONT_FAMILIES } from '@/core/fonts';
import type { TextLayer } from '@/core/types';
import { useT } from '@/i18n';
import { ColorField, NumberField, Segmented, Select, Slider, Toggle, sealHistory } from '../controls';
import { setNested, setProps } from './edit';
import { ShadowEditor, StrokeEditor } from './editors';
import { FontPicker } from './FontPicker';
import { Field, Section } from './Section';

const WEIGHT_NAMES: Record<number, string> = {
  100: 'Thin',
  200: 'ExtraLight',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

export function nearestWeight(weights: number[], w: number): number {
  return weights.reduce((best, x) => (Math.abs(x - w) < Math.abs(best - w) ? x : best), weights[0] ?? 400);
}

function TextContent({ layer }: { layer: TextLayer }) {
  const t = useT();
  const [v, setV] = useState(layer.text);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setV(layer.text);
  }, [layer.text]);
  return (
    <textarea
      className="ps-input ps-ui-props__textarea"
      aria-label={t('ui.text.content')}
      rows={3}
      value={v}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        sealHistory();
      }}
      onChange={(e) => {
        setV(e.target.value);
        setProps([layer.id], { text: e.target.value }, 'text');
      }}
    />
  );
}

export function TextProps({ layer }: { layer: TextLayer }) {
  const t = useT();
  const ids = [layer.id];
  const fam = FONT_FAMILIES.find((f) => f.id === layer.fontFamily) ?? FONT_FAMILIES[0]!;

  return (
    <>
      <Section title={t('ui.text.title')}>
        <TextContent layer={layer} />
        <FontPicker
          value={layer.fontFamily}
          onChange={(id) => {
            const f = FONT_FAMILIES.find((x) => x.id === id);
            setProps(
              ids,
              { fontFamily: id, fontWeight: nearestWeight(f?.weights ?? [400], layer.fontWeight) },
              'font',
            );
          }}
        />
        <div className="ps-row">
          <Select
            label={t('ui.text.weight')}
            value={layer.fontWeight}
            options={fam.weights.map((w) => ({ value: w, label: `${w} ${WEIGHT_NAMES[w] ?? ''}` }))}
            onChange={(w) => setProps(ids, { fontWeight: w })}
          />
          <NumberField
            label={t('ui.text.sizeShort')}
            name={t('ui.text.size')}
            value={layer.fontSize}
            min={4}
            max={1000}
            precision={1}
            onChange={(v) => setProps(ids, { fontSize: v })}
          />
        </div>
        <Field label={t('ui.props.color')}>
          <ColorField
            label={t('ui.text.color')}
            value={layer.color}
            onChange={(c) => setProps(ids, { color: c })}
          />
        </Field>
        <div className="ps-row">
          <Segmented
            label={t('ui.text.align')}
            iconOnly
            value={layer.align}
            options={[
              { value: 'left', label: t('ui.text.alignLeft'), icon: TextAlignStart },
              { value: 'center', label: t('ui.text.alignCenter'), icon: TextAlignCenter },
              { value: 'right', label: t('ui.text.alignRight'), icon: TextAlignEnd },
            ]}
            onChange={(v) => setProps(ids, { align: v })}
          />
          <Segmented
            label={t('ui.text.valign')}
            iconOnly
            value={layer.verticalAlign}
            options={[
              { value: 'top', label: t('ui.text.valignTop'), icon: AlignVerticalJustifyStart },
              { value: 'middle', label: t('ui.text.valignMiddle'), icon: AlignVerticalJustifyCenter },
              { value: 'bottom', label: t('ui.text.valignBottom'), icon: AlignVerticalJustifyEnd },
            ]}
            onChange={(v) => setProps(ids, { verticalAlign: v })}
          />
        </div>
        <Slider
          label={t('ui.text.lineHeight')}
          value={layer.lineHeight}
          min={0.7}
          max={2.5}
          step={0.05}
          defaultValue={1.2}
          onChange={(v) => setProps(ids, { lineHeight: v })}
        />
        <Slider
          label={t('ui.text.letterSpacing')}
          value={layer.letterSpacing}
          min={-10}
          max={40}
          step={0.5}
          defaultValue={0}
          format={(v) => `${v} px`}
          onChange={(v) => setProps(ids, { letterSpacing: v })}
        />
        <div className="ps-ui-props__stack">
          <Toggle
            label={t('ui.text.uppercase')}
            checked={layer.uppercase}
            onChange={(v) => setProps(ids, { uppercase: v })}
          />
          <Toggle
            label={t('ui.text.italic')}
            checked={layer.italic}
            onChange={(v) => setProps(ids, { italic: v })}
          />
          <Toggle
            label={t('ui.text.autoFit')}
            checked={layer.autoFit}
            onChange={(v) => setProps(ids, { autoFit: v })}
          />
        </div>
      </Section>

      <Section title={t('ui.text.effects')} id="text-effects">
        <StrokeEditor
          label={t('ui.text.outline')}
          value={layer.outline}
          max={30}
          onChange={(v) => setProps(ids, { outline: v })}
        />
        <div className="ps-ui-props__stack">
          <Toggle
            label={t('ui.text.pill')}
            checked={layer.pill.enabled}
            onChange={(enabled) => setNested(ids, 'pill', { enabled }, 'enabled')}
          />
          {layer.pill.enabled && (
            <>
              <ColorField
                label={t('ui.text.pillColor')}
                value={layer.pill.color}
                onChange={(color) => setNested(ids, 'pill', { color }, 'color')}
              />
              <div className="ps-row">
                <NumberField
                  label="↔"
                  name={t('ui.text.pillPadX')}
                  value={layer.pill.paddingX}
                  min={0}
                  onChange={(paddingX) => setNested(ids, 'pill', { paddingX }, 'paddingX')}
                />
                <NumberField
                  label="↕"
                  name={t('ui.text.pillPadY')}
                  value={layer.pill.paddingY}
                  min={0}
                  onChange={(paddingY) => setNested(ids, 'pill', { paddingY }, 'paddingY')}
                />
                <NumberField
                  label="R"
                  name={t('ui.props.cornerRadius')}
                  value={layer.pill.radius}
                  min={0}
                  onChange={(radius) => setNested(ids, 'pill', { radius }, 'radius')}
                />
              </div>
            </>
          )}
        </div>
        <ShadowEditor value={layer.shadow} onChange={(v) => setProps(ids, { shadow: v })} />
      </Section>
    </>
  );
}
