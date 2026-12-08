/**
 * Batch mode ('batch' dialog): one template, many photos (and optional titles) -> one design per photo,
 * rendered off-screen in scratch documents and downloaded as one zip. The current document is untouched.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { zipSync, type Zippable } from 'fflate';
import { editor } from '@/core/store';
import type { AssetMeta } from '@/core/types';
import { downloadBlob, exportArtboardFile } from '@/export/export';
import { extForMime, slugify, type ExportFormat } from '@/export/sizing';
import { useT } from '@/i18n';
import {
  defaultPhotoSlot,
  defaultTitleSlot,
  parseTitles,
  planBatch,
  type BatchJob,
} from '@/templates/batch/plan';
import { BUILTIN_TEMPLATES } from '@/templates/builtins';
import { buildScratch, targetSizeFor, templateName } from '@/templates/engine';
import { resolveOptions, type OptionValue, type TemplateSpec } from '@/templates/types';
import type { UserTemplateRecord } from '@/templates/user/model';
import { IMAGE_ACCEPT } from '@/ui/import/importFlow';
import { Dialog, Segmented, Select, Slider } from '@/ui/controls';
import { templateStore, userSpec } from '../runtime';
import { FillForm, slotLabel } from './FillForm';
import { useActiveSize, useBrandTheme, useDebounced, useTempAssets } from './hooks';
import { safeScratch } from './scratch';
import { ScratchPreview } from './ScratchPreview';
import './templates.css';

const PREVIEW_COUNT = 3;
const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

export default function BatchDialog() {
  const t = useT();
  const theme = useBrandTheme();
  const active = useActiveSize();
  const temp = useTempAssets();
  const [userList, setUserList] = useState<UserTemplateRecord[]>([]);
  const [sourceId, setSourceId] = useState<string>(BUILTIN_TEMPLATES[0]!.id);
  const [spec, setSpec] = useState<TemplateSpec>(BUILTIN_TEMPLATES[0]!);
  const [files, setFiles] = useState<File[]>([]);
  const [previewMetas, setPreviewMetas] = useState<AssetMeta[]>([]);
  const [titles, setTitles] = useState('');
  const [options, setOptions] = useState<Record<string, OptionValue>>(() =>
    resolveOptions(BUILTIN_TEMPLATES[0]!),
  );
  const [text, setText] = useState<Record<string, string>>(() =>
    BUILTIN_TEMPLATES[0]!.defaults(resolveOptions(BUILTIN_TEMPLATES[0]!)),
  );
  const [shared, setShared] = useState<Record<string, AssetMeta>>({});
  const [photoSlot, setPhotoSlot] = useState<string | null>(null);
  const [titleSlot, setTitleSlot] = useState<string | null>(null);
  const [format, setFormat] = useState<ExportFormat>('jpeg');
  const [quality, setQuality] = useState(0.9);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancelRef = useRef(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const csvInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void templateStore.list().then(setUserList, () => setUserList([]));
  }, []);

  const slots = useMemo(() => spec.slots(options), [spec, options]);
  const textSlots = slots.filter((s) => s.kind === 'text');
  const photoSlots = slots.filter((s) => s.kind === 'photo');

  // Template change: reset content and slot choices.
  const pickSource = async (id: string) => {
    setSourceId(id);
    let next: TemplateSpec | undefined = BUILTIN_TEMPLATES.find((s) => s.id === id);
    if (!next) {
      const rec = userList.find((r) => `user:${r.id}` === id);
      if (rec) next = await userSpec(rec, false);
    }
    if (!next) return;
    const opts = resolveOptions(next);
    setSpec(next);
    setOptions(opts);
    setText(next.defaults(opts));
    setShared({});
  };
  useEffect(() => {
    setPhotoSlot(defaultPhotoSlot(slots));
    setTitleSlot(defaultTitleSlot(slots));
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps

  // Decode the first photos for the preview.
  useEffect(() => {
    let alive = true;
    const old = previewMetas;
    void (async () => {
      const metas: AssetMeta[] = [];
      for (const f of files.slice(0, PREVIEW_COUNT)) {
        try {
          metas.push(await temp.add(f, f.name.replace(/\.[^.]+$/, '')));
        } catch {
          /* skipped in preview, counted at generation */
        }
        if (!alive) break;
      }
      if (alive) setPreviewMetas(metas);
      else temp.release(metas.map((m) => m.id));
    })();
    if (old.length) temp.release(old.map((m) => m.id));
    return () => {
      alive = false;
    };
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(
    () => parseTitles(titles, textSlots, titleSlot, (s) => slotLabel(t, s)),
    [titles, textSlots, titleSlot, t],
  );
  const ext = format === 'jpeg' ? 'jpg' : format;
  const jobs = useMemo(
    () => planBatch({ photoNames: files.map((f) => f.name), rows, common: text, ext }),
    [files, rows, text, ext],
  );
  const size = targetSizeFor(spec, active);

  const contentFor = (job: BatchJob, photo: AssetMeta | undefined) => ({
    text: job.text,
    photos: { ...shared, ...(photo && photoSlot ? { [photoSlot]: photo } : {}) },
    options,
  });

  const debouncedJobs = useDebounced(jobs, 200);
  const previews = useMemo(
    () =>
      debouncedJobs
        .slice(0, PREVIEW_COUNT)
        .map((job, i) => safeScratch(spec, size, theme, contentFor(job, previewMetas[i]))),
    [debouncedJobs, previewMetas, spec, size.width, size.height, theme, shared, photoSlot, options], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const setSharedPhoto = async (key: string, file: File | null) => {
    const old = shared[key];
    if (old) temp.release([old.id]);
    if (!file) {
      setShared(({ [key]: _, ...rest }) => rest);
      return;
    }
    try {
      const meta = await temp.add(file, file.name);
      setShared((cur) => ({ ...cur, [key]: meta }));
    } catch {
      editor().toast(t('templates.gallery.photoFailed'), 'error');
    }
  };

  const generate = async () => {
    cancelRef.current = false;
    const total = jobs.length;
    setProgress({ done: 0, total });
    const zip: Zippable = {};
    let skipped = 0;
    let written = 0;
    try {
      for (const job of jobs) {
        if (cancelRef.current) break;
        const file = files[job.photo]!;
        const reuse = job.photo < previewMetas.length ? previewMetas[job.photo] : undefined;
        let meta = reuse;
        try {
          meta ??= await temp.add(file, file.name.replace(/\.[^.]+$/, ''));
          const { doc, result } = buildScratch(spec, size, { theme, content: contentFor(job, meta) });
          const base = job.fileName.replace(/\.[^.]+$/, '');
          for (let k = 0; k < result.artboardIds.length; k++) {
            if (cancelRef.current) break;
            const out = await exportArtboardFile(doc, result.artboardIds[k]!, { format, quality, scale: 1 });
            const name =
              result.artboardIds.length > 1
                ? `${base}-${k + 1}.${extForMime(out.blob.type)}`
                : `${base}.${extForMime(out.blob.type)}`;
            zip[name] = [new Uint8Array(await out.blob.arrayBuffer()), { level: 0 }];
            written++;
          }
        } catch (err) {
          console.warn('[batch] skipped', file.name, err);
          skipped++;
        } finally {
          // Keep memory flat: drop each full photo right after its design is encoded.
          if (meta && !reuse) temp.release([meta.id]);
        }
        setProgress({ done: job.index + 1, total });
        await nextFrame();
      }
      if (cancelRef.current) {
        editor().toast(t('templates.batch.cancelled'), 'info');
        return;
      }
      if (written) {
        const blob = new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
        downloadBlob(blob, `${slugify(templateName(spec), 'batch')}-batch.zip`);
      }
      editor().toast(
        skipped
          ? `${t('templates.batch.done', { count: written })}. ${t('templates.batch.skipped', { count: skipped })}`
          : t('templates.batch.done', { count: written }),
        written ? 'success' : 'error',
      );
    } catch (err) {
      console.warn('[batch] failed', err);
      editor().toast(t('templates.batch.failed'), 'error');
    } finally {
      setProgress(null);
    }
  };

  const running = !!progress;
  const hide = new Set([photoSlot ?? '']);
  const close = () => {
    cancelRef.current = true;
    editor().setUi({ dialog: null });
  };

  return (
    <Dialog
      title={t('templates.batch.title')}
      width={1000}
      onClose={close}
      footer={
        running ? (
          <>
            <div
              className="ps-tpl-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
            >
              <span style={{ width: `${(100 * progress.done) / Math.max(1, progress.total)}%` }} />
            </div>
            <span className="ps-tpl-muted">
              {t('templates.batch.progress', { done: progress.done, total: progress.total })}
            </span>
            <button
              type="button"
              className="ps-btn"
              onClick={() => (cancelRef.current = true)}
              data-testid="batch-cancel"
            >
              {t('templates.batch.cancel')}
            </button>
          </>
        ) : (
          <>
            <span className="ps-tpl-spacer" />
            <button
              type="button"
              className="ps-btn ps-btn--primary"
              disabled={!jobs.length || !photoSlot}
              onClick={() => void generate()}
              data-testid="batch-generate"
            >
              {t('templates.batch.generate')}
            </button>
          </>
        )
      }
    >
      <div className="ps-tpl-fill">
        <div className="ps-tpl-fill__form ps-tpl-form">
          <p className="ps-tpl-muted">{t('templates.batch.intro')}</p>
          <label className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.batch.template')}</span>
            <Select
              label={t('templates.batch.template')}
              value={sourceId}
              disabled={running}
              options={[
                ...BUILTIN_TEMPLATES.map((s) => ({ value: s.id, label: templateName(s) })),
                ...userList.map((r) => ({ value: `user:${r.id}`, label: r.name })),
              ]}
              onChange={(v) => void pickSource(v)}
            />
          </label>
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.batch.photos')}</span>
            <div className="ps-tpl-photo">
              <button
                type="button"
                className="ps-btn"
                disabled={running}
                onClick={() => photoInput.current?.click()}
                data-testid="batch-photos"
              >
                <ImagePlus size={16} aria-hidden="true" />
                {t('templates.batch.pickPhotos')}
              </button>
              {files.length > 0 && (
                <span className="ps-tpl-muted">
                  {t('templates.batch.photoCount', { count: files.length })}
                </span>
              )}
              <input
                ref={photoInput}
                type="file"
                accept={IMAGE_ACCEPT}
                multiple
                hidden
                onChange={(e) => {
                  const list = [...(e.target.files ?? [])];
                  e.target.value = '';
                  if (list.length) setFiles(list);
                }}
              />
            </div>
          </div>
          {photoSlots.length ? (
            photoSlots.length > 1 && (
              <label className="ps-tpl-field">
                <span className="ps-tpl-field__label">{t('templates.batch.photoSlot')}</span>
                <Select<string>
                  label={t('templates.batch.photoSlot')}
                  value={photoSlot}
                  options={photoSlots.map((s) => ({ value: s.key, label: slotLabel(t, s) }))}
                  onChange={setPhotoSlot}
                />
              </label>
            )
          ) : (
            <p className="ps-tpl-warn">{t('templates.batch.noPhotoSlot')}</p>
          )}
          <label className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.batch.titles')}</span>
            <textarea
              className="ps-input ps-tpl-textarea"
              rows={4}
              value={titles}
              disabled={running}
              onChange={(e) => setTitles(e.target.value)}
              data-testid="batch-titles"
            />
            <span className="ps-tpl-field__hint">{t('templates.batch.titlesHint')}</span>
          </label>
          <div className="ps-tpl-row">
            {textSlots.length > 1 && (
              <label className="ps-tpl-field">
                <span className="ps-tpl-field__hint">{t('templates.batch.titleSlot')}</span>
                <Select<string>
                  label={t('templates.batch.titleSlot')}
                  value={titleSlot}
                  options={textSlots
                    .filter((s) => !s.code)
                    .map((s) => ({ value: s.key, label: slotLabel(t, s) }))}
                  onChange={setTitleSlot}
                />
              </label>
            )}
            <button
              type="button"
              className="ps-btn ps-tpl-row__end"
              disabled={running}
              onClick={() => csvInput.current?.click()}
            >
              {t('templates.batch.titlesFile')}
            </button>
            <input
              ref={csvInput}
              type="file"
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void f.text().then(setTitles);
              }}
            />
          </div>
          <h3 className="ps-tpl-h">{t('templates.batch.common')}</h3>
          <FillForm
            spec={spec}
            options={options}
            onOption={(k, v) => {
              const next = resolveOptions(spec, { ...options, [k]: v });
              setOptions(next);
              setText((cur) => ({ ...spec.defaults(next), ...cur }));
            }}
            text={text}
            onText={(k, v) => setText((cur) => ({ ...cur, [k]: v }))}
            photos={shared}
            onPhoto={(k, f) => void setSharedPhoto(k, f)}
            hide={hide}
          />
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.batch.format')}</span>
            <Segmented<ExportFormat>
              label={t('templates.batch.format')}
              value={format}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'jpeg', label: 'JPEG' },
                { value: 'webp', label: 'WebP' },
              ]}
              onChange={setFormat}
            />
          </div>
          {format !== 'png' && (
            <Slider
              label={t('templates.batch.quality')}
              value={Math.round(quality * 100)}
              min={40}
              max={100}
              format={(v) => `${v}%`}
              onChange={(v) => setQuality(v / 100)}
            />
          )}
          {spec.id === 'youtube-thumb' && <p className="ps-tpl-muted">{t('templates.batch.noCutout')}</p>}
        </div>
        <div className="ps-tpl-fill__preview">
          <span className="ps-tpl-field__label">{t('templates.batch.preview')}</span>
          <div className="ps-tpl-batch-previews">
            {(previews.length
              ? previews
              : [safeScratch(spec, size, theme, { text, photos: shared, options })]
            ).map((p, i) => (
              <ScratchPreview
                key={i}
                doc={p?.doc ?? null}
                maxWidth={previews.length > 1 ? 190 : 380}
                maxHeight={previews.length > 1 ? 240 : 440}
                className="ps-tpl-shadow"
              />
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
