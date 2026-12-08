/**
 * Timeline bottom panel: transport (play / pause, time), timeline settings, a track per animated layer with
 * draggable keyframe diamonds, a scrubbable playhead, and an inspector for the selected keyframe.
 * Editing from here never ends the preview; edits elsewhere do (see playback.ts).
 */
import { useMemo, useRef, type PointerEvent as RPointerEvent } from 'react';
import { ChevronDown, Diamond, Film, Pause, Play, Plus, SkipBack, Trash2 } from 'lucide-react';
import { flattenArtboard } from '@/core/doc';
import { activeArtboard, singleSelected, useEditor } from '@/core/store';
import type { Easing, Layer } from '@/core/types';
import { getLanguage, useT } from '@/i18n';
import { saveCarouselOptions, loadCarouselOptions } from '@/animation/carousel';
import { ANIM_PROPS, type AnimProp } from '@/animation/sample';
import {
  addKeyframeAt,
  deleteKeyframe,
  getPreset,
  moveKeyframe,
  orderedKeyframes,
  presetsFor,
  setKeyframeEasing,
  setKeyframeValue,
  timelineOf,
  type PresetId,
} from '@/animation/presets';
import {
  applyAnim,
  currentCarouselPlan,
  invalidateCarouselPlan,
  pause,
  seek,
  selectLayer,
  togglePlay,
} from '@/animation/playback';
import { setAnimUi, useAnimUi } from '@/animation/state';
import { formatTime } from '@/animation/timing';
import { NumberField, Select, Toggle, sealHistory } from '@/ui/controls';
import { openVideoExport, setTimelineOpen } from './actions';
import { choosePreset, easingOptions } from './PresetEditor';
import { TimelineSettings } from './TimelineSettings';
import './animation.css';

const PROP_SHORT: Record<AnimProp, string> = {
  dx: 'X',
  dy: 'Y',
  scale: 'S',
  rotation: 'R',
  opacity: 'O',
  reveal: 'T',
  sweep: 'W',
};
/** Displayed as percent. */
const PERCENT: AnimProp[] = ['scale', 'opacity', 'reveal', 'sweep'];

function tickStep(durationMs: number): number {
  if (durationMs <= 2000) return 250;
  if (durationMs <= 6000) return 500;
  if (durationMs <= 15000) return 1000;
  if (durationMs <= 30000) return 2000;
  return 5000;
}

function useTrackTime(trackRef: React.RefObject<HTMLDivElement | null>, duration: number) {
  return (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    return r.width ? (x / r.width) * duration : 0;
  };
}

export default function TimelinePanel() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const selected = useEditor((s) => singleSelected(s));
  const selection = useEditor((s) => s.selection);
  const previewTime = useEditor((s) => s.ui.previewTime);
  const playing = useAnimUi((s) => s.playing);
  const carouselOn = useAnimUi((s) => s.carousel);
  const selectedKey = useAnimUi((s) => s.selectedKey);
  const trackRef = useRef<HTMLDivElement>(null);
  const comma = getLanguage() === 'uk';

  const carousel = carouselOn && doc.artboards.length > 1;
  const tl = timelineOf(ab);
  const duration = Math.max(1, carousel ? currentCarouselPlan(doc).total : tl.duration);
  const timeAt = useTrackTime(trackRef, duration);
  const now = previewTime ?? 0;
  const pct = (ms: number) => `${Math.max(0, Math.min(100, (ms / duration) * 100))}%`;

  const rows = useMemo(() => {
    const ids = flattenArtboard(doc, ab.id).reverse();
    return ids
      .map((id) => doc.layers[id])
      .filter((l): l is Layer => !!l && (!!l.anim?.keyframes.length || selection.includes(l.id)));
  }, [doc, ab.id, selection]);

  const ticks = useMemo(() => {
    const step = tickStep(duration);
    const out: number[] = [];
    for (let x = 0; x <= duration + 1; x += step) out.push(x);
    return out;
  }, [duration]);

  /* ----- scrubbing ----- */
  const scrubStart = (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    seek(timeAt(e.clientX));
  };
  const scrubMove = (e: RPointerEvent<HTMLElement>) => {
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    seek(timeAt(e.clientX));
  };

  /* ----- keyframes ----- */
  const drag = useRef<{ layerId: string; index: number; moved: boolean; x: number } | null>(null);

  const keyDown = (e: RPointerEvent<HTMLButtonElement>, layer: Layer, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pause();
    sealHistory();
    drag.current = { layerId: layer.id, index, moved: false, x: e.clientX };
    setAnimUi({ selectedKey: { layerId: layer.id, index } });
    if (!selection.includes(layer.id) || selection.length !== 1) selectLayer(layer.id);
  };
  const keyMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || carousel) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < 3) return;
    d.moved = true;
    const snap = e.shiftKey ? 100 : 10;
    const time = Math.round(Math.min(tl.duration, timeAt(e.clientX)) / snap) * snap;
    let idx = d.index;
    applyAnim(
      t('animation.timeline.keyframe'),
      (dr) => {
        const anim = dr.layers[d.layerId]?.anim;
        if (anim) idx = moveKeyframe(anim, d.index, time, tl.duration);
      },
      `kf:${d.layerId}`,
    );
    d.index = idx;
    setAnimUi({ selectedKey: { layerId: d.layerId, index: idx } });
    seek(time);
  };
  const keyUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) sealHistory();
    else if (d) {
      const kf = orderedKeyframes(doc.layers[d.layerId]?.anim ?? { keyframes: [] })[d.index];
      if (kf) seek(kf.t);
    }
  };

  const deleteSelectedKey = () => {
    if (!selectedKey) return;
    sealHistory();
    applyAnim(t('animation.timeline.deleteKey'), (d) =>
      deleteKeyframe(d, selectedKey.layerId, selectedKey.index),
    );
    setAnimUi({ selectedKey: null });
  };

  const addKey = (layer: Layer) => {
    sealHistory();
    let idx = -1;
    applyAnim(t('animation.timeline.addKey'), (d) => {
      idx = addKeyframeAt(d, layer.id, Math.min(now, tl.duration));
      const a = d.artboards.find((x) => x.id === layer.artboardId);
      if (a && !a.timeline) a.timeline = { duration: tl.duration, fps: tl.fps, loop: tl.loop };
    });
    if (idx >= 0) setAnimUi({ selectedKey: { layerId: layer.id, index: idx } });
  };

  const keyLayer = selectedKey ? doc.layers[selectedKey.layerId] : undefined;
  const keyFrames = keyLayer?.anim ? orderedKeyframes(keyLayer.anim) : [];
  const kf = selectedKey ? keyFrames[selectedKey.index] : undefined;

  const carouselOpts = loadCarouselOptions();
  const slots = carousel ? currentCarouselPlan(doc).slots : [];

  return (
    <section
      className="ps-anim-tl"
      aria-label={t('animation.timeline.label')}
      data-testid="animation-timeline"
      onKeyDown={(e) => {
        if (
          (e.key === 'Delete' || e.key === 'Backspace') &&
          selectedKey &&
          e.target instanceof HTMLButtonElement
        ) {
          e.preventDefault();
          e.stopPropagation();
          deleteSelectedKey();
        }
      }}
    >
      <div className="ps-anim-tl__bar">
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          title={t('animation.timeline.toStart')}
          aria-label={t('animation.timeline.toStart')}
          onClick={() => seek(0)}
        >
          <SkipBack size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ps-btn ps-btn--primary ps-btn--icon"
          title={`${playing ? t('animation.timeline.pause') : t('animation.timeline.play')} (Shift + Space)`}
          aria-label={playing ? t('animation.timeline.pause') : t('animation.timeline.play')}
          aria-pressed={playing}
          data-testid="animation-play"
          onClick={togglePlay}
        >
          {playing ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
        <span className="ps-anim-tl__time" aria-live="off">
          {formatTime(now, comma)} / {formatTime(duration, comma)}
        </span>
        <span className="ps-anim-tl__sep" />
        {!carousel && <TimelineSettings inline />}
        {doc.artboards.length > 1 && (
          <div className="ps-anim-tl__carousel" title={t('animation.timeline.carouselHint')}>
            <Toggle
              label={t('animation.timeline.carousel')}
              checked={carouselOn}
              onChange={(v) => {
                pause();
                invalidateCarouselPlan();
                setAnimUi({ carousel: v, selectedKey: null });
                seek(0);
              }}
            />
            {carousel && (
              <div className="ps-anim-tl__num" title={t('animation.timeline.transition')}>
                <NumberField
                  label="ms"
                  name={t('animation.timeline.transition')}
                  value={carouselOpts.transitionMs}
                  min={0}
                  max={2000}
                  step={50}
                  onChange={(v) => {
                    saveCarouselOptions({ ...carouselOpts, transitionMs: v });
                    invalidateCarouselPlan();
                    seek(now);
                  }}
                />
              </div>
            )}
          </div>
        )}
        <span className="ps-anim-tl__grow" />
        {!carousel && selected && (
          <Select
            label={t('animation.timeline.addFor')}
            value={null}
            options={presetsFor(selected).map((p) => ({ value: p.id as string, label: t(p.labelKey) }))}
            onChange={(v) => choosePreset(selected, v as PresetId)}
            className="ps-anim-tl__add"
          />
        )}
        {!carousel && selected && (
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            title={t('animation.timeline.addKey')}
            aria-label={t('animation.timeline.addKey')}
            onClick={() => addKey(selected)}
          >
            <Plus size={15} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          title={t('animation.panel.exportVideo')}
          aria-label={t('animation.panel.exportVideo')}
          onClick={openVideoExport}
        >
          <Film size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          title={`${t('animation.timeline.collapse')} (Shift + T)`}
          aria-label={t('animation.timeline.collapse')}
          onClick={() => setTimelineOpen(false)}
        >
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="ps-anim-tl__body">
        <div className="ps-anim-tl__names">
          <div className="ps-anim-tl__corner" />
          {carousel
            ? slots.map((s) => (
                <div key={s.artboardId} className="ps-anim-tl__name">
                  {doc.artboards.find((a) => a.id === s.artboardId)?.name}
                </div>
              ))
            : rows.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={`ps-anim-tl__name${selection.includes(l.id) ? ' is-selected' : ''}`}
                  onClick={() => selectLayer(l.id)}
                  title={l.name}
                >
                  <span>{l.name || l.type}</span>
                  <em>
                    {l.anim ? t(getPreset(l.anim.preset?.id)?.labelKey ?? 'animation.presets.custom') : ''}
                  </em>
                </button>
              ))}
        </div>
        <div className="ps-anim-tl__tracks">
          <div className="ps-anim-tl__lane" ref={trackRef}>
            <div
              className="ps-anim-tl__ruler"
              role="slider"
              tabIndex={0}
              aria-label={t('animation.timeline.scrub')}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(now)}
              aria-valuetext={formatTime(now, comma)}
              onPointerDown={scrubStart}
              onPointerMove={scrubMove}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 1000 : 1000 / tl.fps;
                if (e.key === 'ArrowRight') seek(now + step);
                else if (e.key === 'ArrowLeft') seek(now - step);
                else if (e.key === 'Home') seek(0);
                else if (e.key === 'End') seek(duration);
                else return;
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              {ticks.map((x) => (
                <span key={x} className="ps-anim-tl__tick" style={{ left: pct(x) }}>
                  {formatTime(x, comma).replace(/^0:/, '')}
                </span>
              ))}
            </div>
            {carousel
              ? slots.map((s) => (
                  <div
                    key={s.artboardId}
                    className="ps-anim-tl__row"
                    onPointerDown={scrubStart}
                    onPointerMove={scrubMove}
                  >
                    <span
                      className="ps-anim-tl__slot"
                      style={{ left: pct(s.start), width: pct(s.duration) }}
                    />
                  </div>
                ))
              : rows.map((l) => (
                  <div
                    key={l.id}
                    className={`ps-anim-tl__row${selection.includes(l.id) ? ' is-selected' : ''}`}
                    onPointerDown={scrubStart}
                    onPointerMove={scrubMove}
                  >
                    {l.anim && <KeyBar layer={l} pct={pct} />}
                    {(l.anim ? orderedKeyframes(l.anim) : []).map((k, i) => {
                      const active = selectedKey?.layerId === l.id && selectedKey.index === i;
                      return (
                        <button
                          key={i}
                          type="button"
                          className={`ps-anim-tl__key${active ? ' is-active' : ''}`}
                          style={{ left: pct(k.t) }}
                          aria-label={t('animation.timeline.keyframeOf', {
                            name: l.name,
                            time: formatTime(k.t, comma),
                          })}
                          aria-pressed={active}
                          onPointerDown={(e) => keyDown(e, l, i)}
                          onPointerMove={keyMove}
                          onPointerUp={keyUp}
                          onPointerCancel={keyUp}
                        >
                          <Diamond size={11} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                ))}
            {!carousel && rows.length === 0 && (
              <p className="ps-anim-tl__empty">{t('animation.timeline.empty')}</p>
            )}
            {!carousel && duration > tl.duration && (
              <span className="ps-anim-tl__beyond" style={{ left: pct(tl.duration) }} />
            )}
            <span
              className={`ps-anim-tl__playhead${previewTime === null ? ' is-idle' : ''}`}
              style={{ left: pct(now) }}
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {!carousel && keyLayer && kf && selectedKey && (
        <div className="ps-anim-tl__inspector">
          <span className="ps-anim-tl__kflabel">
            <Diamond size={12} aria-hidden="true" /> {keyLayer.name}
          </span>
          <div className="ps-anim-tl__num ps-anim-tl__num--time" title={t('animation.timeline.time')}>
            <NumberField
              label="t"
              name={t('animation.timeline.time')}
              value={kf.t}
              min={0}
              max={tl.duration}
              step={10}
              unit={t('animation.units.ms')}
              onChange={(v) => {
                let idx = selectedKey.index;
                applyAnim(
                  t('animation.timeline.keyframe'),
                  (d) => {
                    const anim = d.layers[keyLayer.id]?.anim;
                    if (anim) idx = moveKeyframe(anim, selectedKey.index, v, tl.duration);
                  },
                  `kf:${keyLayer.id}`,
                );
                setAnimUi({ selectedKey: { layerId: keyLayer.id, index: idx } });
                seek(v);
              }}
            />
          </div>
          <Select
            label={t('animation.params.easing')}
            value={kf.easing ?? 'linear'}
            options={easingOptions(t)}
            onChange={(v: Easing) =>
              applyAnim(t('animation.params.easing'), (d) =>
                setKeyframeEasing(d, keyLayer.id, selectedKey.index, v),
              )
            }
            className="ps-anim-tl__easing"
          />
          {ANIM_PROPS.map((p) => (
            <div key={p} className="ps-anim-tl__num" title={t(`animation.props.${p}`)}>
              <NumberField
                label={PROP_SHORT[p]}
                name={t(`animation.props.${p}`)}
                value={typeof kf[p] === 'number' ? kf[p] : null}
                scale={PERCENT.includes(p) ? 100 : 1}
                precision={0}
                step={1}
                unit={PERCENT.includes(p) ? '%' : p === 'rotation' ? '°' : undefined}
                onChange={(v) =>
                  applyAnim(
                    t(`animation.props.${p}`),
                    (d) => setKeyframeValue(d, keyLayer.id, selectedKey.index, p, v),
                    `kfv:${keyLayer.id}:${p}`,
                  )
                }
              />
            </div>
          ))}
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon ps-btn--danger"
            title={t('animation.timeline.deleteKey')}
            aria-label={t('animation.timeline.deleteKey')}
            onClick={deleteSelectedKey}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  );
}

/** Thin bar between the first and the last keyframe of a layer. */
function KeyBar({ layer, pct }: { layer: Layer; pct: (ms: number) => string }) {
  const ks = layer.anim?.keyframes ?? [];
  if (ks.length < 2) return null;
  const a = Math.min(...ks.map((k) => k.t));
  const b = Math.max(...ks.map((k) => k.t));
  return (
    <span className="ps-anim-tl__bar-span" style={{ left: pct(a), width: `calc(${pct(b)} - ${pct(a)})` }} />
  );
}
