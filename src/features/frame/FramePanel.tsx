import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowDownRight, ArrowUpLeft, ArrowUpRight, Frame } from 'lucide-react';
import { FONT_FAMILIES } from '@/core/fonts';
import { DEFAULT_HANDLE } from '@/core/doc';
import { activeArtboard, editor, useEditor } from '@/core/store';
import type { ImageLayer } from '@/core/types';
import { t as tt, useT } from '@/i18n';
import { ColorField, Segmented, Select, Slider, Toggle, sealHistory } from '@/ui/controls';
import { Section } from '@/ui/properties/Section';
import { applyFrame, hasFrame, removeFrame } from './apply';
import { DEFAULT_FRAME, FRAME_PRESETS, findMainImage, type FrameSettings } from './layout';
import './frame.css';

const OPTIONS_KEY = 'feature:frame';

function readSettings(): FrameSettings {
  const o = editor().ui.toolOptions[OPTIONS_KEY] as Partial<FrameSettings> | undefined;
  return { ...DEFAULT_FRAME, ...o };
}

/** Run the frame as one undoable command. `live` merges continuous edits into one step. */
export function runFrame(s: FrameSettings, opts: { imageId?: string | null; live?: boolean } = {}): void {
  const st = editor();
  const ab = activeArtboard(st);
  if (!opts.live) sealHistory();
  let imageId: string | null = null;
  st.apply(
    tt('frame.apply'),
    (d) => {
      imageId = applyFrame(d, ab.id, s, {
        handle: d.settings.handle || DEFAULT_HANDLE,
        selection: opts.imageId ? [opts.imageId] : st.selection,
      }).imageId;
    },
    opts.live ? { mergeKey: `frame:${ab.id}` } : undefined,
  );
  if (!opts.live) {
    sealHistory();
    if (!imageId) st.toast(tt('frame.noImage'), 'info');
  }
}

export function FramePanel() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  useEditor((s) => s.ui.toolOptions[OPTIONS_KEY]);
  const s = readSettings();
  const framed = hasFrame(doc, ab.id);
  const images = useMemo(
    () =>
      Object.values(doc.layers).filter((l): l is ImageLayer => l.type === 'image' && l.artboardId === ab.id),
    [doc.layers, ab.id],
  );
  const main = findMainImage(doc, ab.id);
  const [imageId, setImageId] = useState<string | null>(null);
  const chosen = images.find((i) => i.id === imageId)?.id ?? main?.id ?? null;

  const [title, setTitle] = useState(s.title);
  const [subtitle, setSubtitle] = useState(s.subtitle);
  useEffect(() => {
    setTitle(s.title);
    setSubtitle(s.subtitle);
  }, [s.title, s.subtitle]);

  const update = (patch: Partial<FrameSettings>, applyNow = false) => {
    const next = { ...s, ...patch };
    editor().setToolOptions(OPTIONS_KEY, patch);
    if (applyNow) runFrame(next, { imageId: chosen });
    else if (framed) runFrame(next, { imageId: chosen, live: true });
  };

  const corners = [
    { value: 'tl' as const, label: t('frame.corners.tl'), icon: ArrowUpLeft },
    { value: 'tr' as const, label: t('frame.corners.tr'), icon: ArrowUpRight },
    { value: 'bl' as const, label: t('frame.corners.bl'), icon: ArrowDownLeft },
    { value: 'br' as const, label: t('frame.corners.br'), icon: ArrowDownRight },
  ];

  return (
    <Section title={t('frame.title')} id="frame">
      <p className="ps-ui-props__note">{t('frame.hint')}</p>
      <div className="ps-feat-frame__presets" role="group" aria-label={t('frame.presetsLabel')}>
        {FRAME_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`ps-feat-frame__preset ps-feat-frame__preset--${p.id}`}
            data-testid={`frame-preset-${p.id}`}
            onClick={() => update(p.patch, true)}
          >
            <span className="ps-feat-frame__swatch" aria-hidden="true" />
            {t(p.labelKey)}
          </button>
        ))}
      </div>

      {images.length > 1 && (
        <Select
          label={t('frame.mainImage')}
          showLabel
          value={chosen}
          options={images.map((i) => ({ value: i.id, label: i.name }))}
          onChange={(id) => {
            setImageId(id);
            if (framed) runFrame(s, { imageId: id });
          }}
        />
      )}

      <label className="ps-ui-field">
        <span className="ps-label">{t('frame.titleText')}</span>
        <textarea
          className="ps-input"
          rows={2}
          value={title}
          placeholder={t('frame.titlePlaceholder')}
          onChange={(e) => {
            setTitle(e.target.value);
            update({ title: e.target.value });
          }}
          onBlur={sealHistory}
        />
      </label>
      <label className="ps-ui-field">
        <span className="ps-label">{t('frame.subtitleText')}</span>
        <textarea
          className="ps-input"
          rows={2}
          value={subtitle}
          placeholder={t('frame.subtitlePlaceholder')}
          onChange={(e) => {
            setSubtitle(e.target.value);
            update({ subtitle: e.target.value });
          }}
          onBlur={sealHistory}
        />
      </label>

      <span className="ps-label">{t('frame.background')}</span>
      <Segmented
        label={t('frame.background')}
        value={s.background}
        options={[
          { value: 'solid', label: t('frame.bg.solid') },
          { value: 'gradient', label: t('frame.bg.gradient') },
          { value: 'blur', label: t('frame.bg.blur') },
        ]}
        onChange={(background) => update({ background })}
      />
      {s.background === 'solid' && (
        <ColorField
          label={t('frame.bgColor')}
          value={s.color}
          allowAlpha={false}
          onChange={(color) => update({ color })}
        />
      )}
      {s.background === 'gradient' && (
        <>
          <div className="ps-row">
            <ColorField
              label={t('frame.gradFrom')}
              value={s.gradientFrom}
              allowAlpha={false}
              compact
              onChange={(gradientFrom) => update({ gradientFrom })}
            />
            <ColorField
              label={t('frame.gradTo')}
              value={s.gradientTo}
              allowAlpha={false}
              compact
              onChange={(gradientTo) => update({ gradientTo })}
            />
          </div>
          <Slider
            label={t('frame.angle')}
            value={s.gradientAngle}
            min={0}
            max={360}
            defaultValue={135}
            format={(v) => `${Math.round(v)}°`}
            onChange={(gradientAngle) => update({ gradientAngle })}
          />
        </>
      )}
      {s.background === 'blur' && (
        <>
          {!main && <p className="ps-ui-props__note">{t('frame.noImage')}</p>}
          <Slider
            label={t('frame.blur')}
            value={s.blur}
            min={0}
            max={160}
            defaultValue={60}
            onChange={(blur) => update({ blur })}
          />
          <Slider
            label={t('frame.dim')}
            value={s.dim}
            min={0}
            max={0.8}
            step={0.01}
            defaultValue={0.2}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(dim) => update({ dim })}
          />
        </>
      )}

      <Slider
        label={t('frame.padding')}
        value={s.padding}
        min={0}
        max={25}
        step={0.5}
        defaultValue={DEFAULT_FRAME.padding}
        format={(v) => `${v}%`}
        onChange={(padding) => update({ padding })}
      />
      <Slider
        label={t('frame.radius')}
        value={s.radius}
        min={0}
        max={10}
        step={0.25}
        defaultValue={DEFAULT_FRAME.radius}
        format={(v) => `${v}%`}
        onChange={(radius) => update({ radius })}
      />
      <Toggle label={t('frame.shadow')} checked={s.shadow} onChange={(shadow) => update({ shadow })} />
      {s.shadow && (
        <Slider
          label={t('frame.shadowStrength')}
          value={s.shadowStrength}
          min={0}
          max={1}
          step={0.05}
          defaultValue={0.5}
          format={(v) => `${Math.round(v * 100)}%`}
          onChange={(shadowStrength) => update({ shadowStrength })}
        />
      )}

      <Toggle
        label={t('frame.handle', { handle: doc.settings.handle || DEFAULT_HANDLE })}
        checked={s.showHandle}
        onChange={(showHandle) => update({ showHandle })}
      />
      {s.showHandle && (
        <Segmented
          label={t('frame.corner')}
          iconOnly
          value={s.handleCorner}
          options={corners}
          onChange={(handleCorner) => update({ handleCorner })}
        />
      )}

      <div className="ps-row">
        <Select
          label={t('frame.font')}
          value={s.fontFamily}
          options={FONT_FAMILIES.map((f) => ({ value: f.id, label: f.label }))}
          onChange={(fontFamily) => update({ fontFamily })}
        />
        <ColorField
          label={t('frame.textColor')}
          value={s.textColor}
          compact
          onChange={(textColor) => update({ textColor })}
        />
      </div>
      <Segmented
        label={t('frame.align')}
        value={s.align}
        options={[
          { value: 'left', label: t('frame.alignLeft') },
          { value: 'center', label: t('frame.alignCenter') },
        ]}
        onChange={(align) => update({ align })}
      />

      <div className="ps-row">
        <button
          type="button"
          className="ps-btn ps-btn--primary ps-feat-frame__apply"
          onClick={() => runFrame(s, { imageId: chosen })}
        >
          <Frame size={15} />
          {framed ? t('frame.reapply') : t('frame.apply')}
        </button>
        {framed && (
          <button
            type="button"
            className="ps-btn"
            onClick={() => editor().apply(t('frame.remove'), (d) => removeFrame(d, ab.id))}
          >
            {t('frame.remove')}
          </button>
        )}
      </div>
    </Section>
  );
}
