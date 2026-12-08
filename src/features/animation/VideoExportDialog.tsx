/**
 * Video export dialog: MP4 / WebM / GIF, size presets (Reels, LinkedIn, artboard size), fit, fps, single
 * artboard or carousel, optional music; estimated size before export, progress and cancel during export.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Music, Trash2, X } from 'lucide-react';
import { activeArtboard, editor, useEditor } from '@/core/store';
import { getLanguage, useT } from '@/i18n';
import { downloadBlob } from '@/export/export';
import { DEFAULT_AUDIO, AudioImportError, importAudio } from '@/animation/audio';
import { carouselPlan, loadCarouselOptions } from '@/animation/carousel';
import { applyAnim } from '@/animation/playback';
import { defaultTimeline, timelineOf } from '@/animation/presets';
import { useAnimUi } from '@/animation/state';
import {
  clampFps,
  estimateBytes,
  formatSize,
  formatTime,
  GIF_MAX_FPS,
  GIF_MAX_MS,
  outputSize,
  SIZE_PRESETS,
  type SizePresetId,
  type VideoFormat,
} from '@/animation/timing';
import type { VideoExportRequest } from '@/animation/export/run';
import type { EncodePlan } from '@/animation/export/video';
import { NumberField, Slider, Toggle, sealHistory } from '@/ui/controls';
import { Modal } from '@/ui/import/Modal';
import './animation.css';

interface Settings {
  format: VideoFormat;
  size: SizePresetId;
  fit: 'contain' | 'cover';
  fps: number;
  audio: boolean;
}

const STORAGE_KEY = 'ps.anim.export';
const DEFAULTS: Settings = { format: 'mp4', size: 'reels', fit: 'contain', fps: 30, audio: true };
const FPS_VIDEO = [24, 25, 30, 60];
const FPS_GIF = [10, 12, 15];

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Settings> | null;
    if (!raw) return DEFAULTS;
    return {
      format: raw.format === 'webm' || raw.format === 'gif' ? raw.format : 'mp4',
      size: SIZE_PRESETS.some((s) => s.id === raw.size) ? raw.size! : DEFAULTS.size,
      fit: raw.fit === 'cover' ? 'cover' : 'contain',
      fps: typeof raw.fps === 'number' ? raw.fps : DEFAULTS.fps,
      audio: raw.audio !== false,
    };
  } catch {
    return DEFAULTS;
  }
}

type Busy = { phase: 'prepare' | 'frames'; done: number; total: number };

export default function VideoExportDialog() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const setUi = useEditor((s) => s.setUi);
  const carouselPref = useAnimUi((s) => s.carousel);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [carousel, setCarousel] = useState(carouselPref && doc.artboards.length > 1);
  const [plan, setPlan] = useState<EncodePlan | null | 'checking'>('checking');
  const [busy, setBusy] = useState<Busy | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const comma = getLanguage() === 'uk';

  const { format, size, fit, audio } = settings;
  const fps = clampFps(format === 'gif' ? Math.min(settings.fps, GIF_MAX_FPS) : settings.fps, format);
  const out = useMemo(() => outputSize(size, ab, format), [size, ab, format]);
  const track = ab.timeline?.audio;
  const withAudio = audio && !!track && format !== 'gif';
  const req: VideoExportRequest = useMemo(
    () => ({ format, size, fit, fps, carousel, carouselOptions: loadCarouselOptions(), audio: withAudio }),
    [format, size, fit, fps, carousel, withAudio],
  );
  const fullDuration = useMemo(
    () =>
      carousel && doc.artboards.length > 1
        ? carouselPlan(doc, loadCarouselOptions()).total
        : timelineOf(ab).duration,
    [carousel, doc, ab],
  );
  const duration = format === 'gif' ? Math.min(fullDuration, GIF_MAX_MS) : fullDuration;
  const estimate = estimateBytes({
    format,
    width: out.width,
    height: out.height,
    fps,
    durationMs: duration,
    audio: withAudio,
  });
  const aspectDiffers = Math.abs(out.width / out.height - ab.width / ab.height) > 0.01 || carousel;

  const update = (patch: Partial<Settings>) =>
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });

  // Which encoder this browser can use for the chosen format and size.
  useEffect(() => {
    if (format === 'gif') {
      setPlan(null);
      return;
    }
    let cancelled = false;
    setPlan('checking');
    void import('@/animation/export/video')
      .then((m) => m.planEncode(format, out.width, out.height, fps, withAudio))
      .then((p) => !cancelled && setPlan(p))
      .catch(() => !cancelled && setPlan(null));
    return () => {
      cancelled = true;
    };
  }, [format, out.width, out.height, fps, withAudio]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const close = () => {
    if (busy) abortRef.current?.abort();
    setUi({ dialog: null });
  };

  const run = async () => {
    if (busy) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy({ phase: 'prepare', done: 0, total: 1 });
    try {
      const m = await import('@/animation/export/run');
      const res = await m.exportVideo(doc, ab.id, req, {
        signal: ctrl.signal,
        onProgress: (p) => setBusy(p),
      });
      downloadBlob(res.blob, res.fileName);
      editor().toast(t('animation.export.done', { name: res.fileName }), 'success');
      if (res.audioDropped) editor().toast(t('animation.export.audioDropped'), 'info');
      setUi({ dialog: null });
    } catch (err) {
      if (ctrl.signal.aborted || (err as Error)?.name === 'AbortError')
        editor().toast(t('animation.export.canceled'), 'info');
      else {
        console.warn('[video export]', err);
        editor().toast(t('animation.export.failed'), 'error');
      }
    } finally {
      abortRef.current = null;
      setBusy(null);
    }
  };

  /* ----- music ----- */
  const setAudio = (patch: Partial<NonNullable<typeof track>> | null, label: string, mergeKey?: string) =>
    applyAnim(
      label,
      (d) => {
        const a = d.artboards.find((x) => x.id === ab.id);
        if (!a) return;
        if (!a.timeline) a.timeline = defaultTimeline();
        if (patch === null) delete a.timeline.audio;
        else if (a.timeline.audio) Object.assign(a.timeline.audio, patch);
      },
      mergeKey,
    );

  const pickAudio = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { meta } = await importAudio(file);
      sealHistory();
      applyAnim(t('animation.audio.title'), (d) => {
        d.assets[meta.id] = meta;
        const a = d.artboards.find((x) => x.id === ab.id);
        if (!a) return;
        if (!a.timeline) a.timeline = defaultTimeline();
        a.timeline.audio = { ...DEFAULT_AUDIO, ...a.timeline.audio, offset: 0, assetId: meta.id };
      });
      sealHistory();
      update({ audio: true });
      editor().toast(t('animation.audio.added'), 'success');
    } catch (err) {
      const code = err instanceof AudioImportError ? err.code : 'decode-failed';
      editor().toast(t(`animation.audio.errors.${code}`), 'error');
    }
  };

  const unsupported = format !== 'gif' && plan === null;
  const notes: string[] = [];
  if (format !== 'gif' && plan && plan !== 'checking') {
    if (plan.encoder === 'recorder') notes.push(t('animation.export.recorderNote'));
    if (plan.container !== format) notes.push(t('animation.export.containerFallback'));
  }
  if (format === 'gif' && fullDuration > GIF_MAX_MS)
    notes.push(t('animation.export.gifCapped', { seconds: GIF_MAX_MS / 1000 }));
  if (!carousel && !ab.timeline) notes.push(t('animation.export.noTimeline', { seconds: duration / 1000 }));

  const units = { kb: t('animation.export.kb'), mb: t('animation.export.mb') };
  const pct = busy && busy.total ? Math.round((busy.done / busy.total) * 100) : 0;

  return (
    <Modal
      title={t('animation.export.title')}
      onClose={close}
      narrow
      footer={
        busy ? (
          <>
            <div className="ps-anim-export__progress" role="status" aria-live="polite">
              <span>
                {busy.phase === 'prepare'
                  ? t('animation.export.preparing')
                  : t('animation.export.progress', { done: busy.done, total: busy.total })}
              </span>
              <span className="ps-io-progress__bar" aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </span>
            </div>
            <button type="button" className="ps-btn" data-autofocus onClick={() => abortRef.current?.abort()}>
              <X size={16} aria-hidden="true" />
              {t('animation.export.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            data-autofocus
            data-testid="video-export-run"
            disabled={unsupported || plan === 'checking'}
            onClick={() => void run()}
          >
            <Download size={16} aria-hidden="true" />
            {t('animation.export.export')}
          </button>
        )
      }
    >
      <div className="ps-io-fields ps-anim-export">
        <fieldset className="ps-io-field" disabled={!!busy}>
          <legend className="ps-label">{t('animation.export.format')}</legend>
          <div className="ps-io-seg" role="group" aria-label={t('animation.export.format')}>
            {(['mp4', 'webm', 'gif'] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={format === f}
                onClick={() =>
                  update({ format: f, fps: f === 'gif' ? Math.min(settings.fps, GIF_MAX_FPS) : settings.fps })
                }
              >
                {f.toUpperCase()}
              </button>
            ))}
          </div>
          <span className="ps-io-size">{t(`animation.export.formatHint.${format}`)}</span>
        </fieldset>

        <fieldset className="ps-io-field" disabled={!!busy}>
          <legend className="ps-label">{t('animation.export.size')}</legend>
          <div className="ps-anim-export__sizes" role="group" aria-label={t('animation.export.size')}>
            {SIZE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="ps-btn"
                aria-pressed={size === p.id}
                onClick={() => update({ size: p.id, ...(p.fps ? { fps: p.fps } : {}) })}
              >
                {t(p.labelKey)}
              </button>
            ))}
          </div>
          <span className="ps-io-size">
            {out.width} x {out.height} px · {fps} fps · {formatTime(duration, comma)}
          </span>
          {aspectDiffers && (
            <div className="ps-io-seg" role="group" aria-label={t('animation.export.fit')}>
              <button
                type="button"
                aria-pressed={fit === 'contain'}
                onClick={() => update({ fit: 'contain' })}
              >
                {t('animation.export.fitContain')}
              </button>
              <button type="button" aria-pressed={fit === 'cover'} onClick={() => update({ fit: 'cover' })}>
                {t('animation.export.fitCover')}
              </button>
            </div>
          )}
        </fieldset>

        <fieldset className="ps-io-field" disabled={!!busy}>
          <legend className="ps-label">{t('animation.export.fps')}</legend>
          <div className="ps-io-seg" role="group" aria-label={t('animation.export.fps')}>
            {(format === 'gif' ? FPS_GIF : FPS_VIDEO).map((f) => (
              <button key={f} type="button" aria-pressed={fps === f} onClick={() => update({ fps: f })}>
                {f}
              </button>
            ))}
          </div>
        </fieldset>

        {doc.artboards.length > 1 && (
          <fieldset className="ps-io-field" disabled={!!busy}>
            <legend className="ps-label">{t('animation.export.source')}</legend>
            <label className="ps-io-radio">
              <input
                type="radio"
                name="ps-anim-src"
                checked={!carousel}
                onChange={() => setCarousel(false)}
              />
              {t('animation.export.sourceCurrent')}
            </label>
            <label className="ps-io-radio">
              <input type="radio" name="ps-anim-src" checked={carousel} onChange={() => setCarousel(true)} />
              {t('animation.export.sourceCarousel', { count: doc.artboards.length })}
            </label>
          </fieldset>
        )}

        {format !== 'gif' && (
          <fieldset className="ps-io-field ps-anim-audio" disabled={!!busy}>
            <legend className="ps-label">
              <Music size={13} aria-hidden="true" /> {t('animation.audio.title')}
            </legend>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                void pickAudio(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {track ? (
              <>
                <div className="ps-row">
                  <Toggle
                    label={t('animation.audio.include')}
                    checked={audio}
                    onChange={(v) => update({ audio: v })}
                  />
                  <span className="ps-anim-audio__name" title={doc.assets[track.assetId]?.name}>
                    {doc.assets[track.assetId]?.name ?? ''}
                  </span>
                  <button type="button" className="ps-btn" onClick={() => fileRef.current?.click()}>
                    {t('animation.audio.replace')}
                  </button>
                  <button
                    type="button"
                    className="ps-btn ps-btn--ghost ps-btn--icon"
                    title={t('animation.audio.remove')}
                    aria-label={t('animation.audio.remove')}
                    onClick={() => setAudio(null, t('animation.audio.remove'))}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
                {audio && (
                  <>
                    <Slider
                      label={t('animation.audio.volume')}
                      value={track.volume}
                      min={0}
                      max={1}
                      step={0.01}
                      defaultValue={DEFAULT_AUDIO.volume}
                      format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) =>
                        setAudio({ volume: v }, t('animation.audio.volume'), `audio:${ab.id}:vol`)
                      }
                    />
                    <div className="ps-row">
                      <div className="ps-ui-field">
                        <span className="ps-label">{t('animation.audio.fadeIn')}</span>
                        <NumberField
                          label="ms"
                          name={t('animation.audio.fadeIn')}
                          value={track.fadeIn}
                          min={0}
                          max={10000}
                          step={100}
                          onChange={(v) =>
                            setAudio({ fadeIn: v }, t('animation.audio.fadeIn'), `audio:${ab.id}:fi`)
                          }
                        />
                      </div>
                      <div className="ps-ui-field">
                        <span className="ps-label">{t('animation.audio.fadeOut')}</span>
                        <NumberField
                          label="ms"
                          name={t('animation.audio.fadeOut')}
                          value={track.fadeOut}
                          min={0}
                          max={10000}
                          step={100}
                          onChange={(v) =>
                            setAudio({ fadeOut: v }, t('animation.audio.fadeOut'), `audio:${ab.id}:fo`)
                          }
                        />
                      </div>
                      <div className="ps-ui-field">
                        <span className="ps-label">{t('animation.audio.offset')}</span>
                        <NumberField
                          label="s"
                          name={t('animation.audio.offset')}
                          value={track.offset}
                          scale={0.001}
                          precision={1}
                          min={0}
                          max={3600}
                          step={0.5}
                          onChange={(v) =>
                            setAudio({ offset: v }, t('animation.audio.offset'), `audio:${ab.id}:off`)
                          }
                        />
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="ps-row">
                <button type="button" className="ps-btn" onClick={() => fileRef.current?.click()}>
                  <Music size={15} aria-hidden="true" />
                  {t('animation.audio.pick')}
                </button>
              </div>
            )}
            <span className="ps-io-size">{t('animation.audio.hint')}</span>
          </fieldset>
        )}

        <div className="ps-io-estimate" aria-live="polite">
          <span className="ps-label">{t('animation.export.estimate')}</span>
          <strong>
            {format === 'gif'
              ? `~${formatSize(estimate, units, comma)}`
              : t('animation.export.upTo', { size: formatSize(estimate, units, comma) })}
          </strong>
          {plan === 'checking' && format !== 'gif' && <span>{t('animation.export.checking')}</span>}
          {unsupported && <span className="ps-io-warn">{t('animation.export.unsupported')}</span>}
          {notes.map((n) => (
            <span key={n} className="ps-io-warn">
              {n}
            </span>
          ))}
        </div>
      </div>
    </Modal>
  );
}
