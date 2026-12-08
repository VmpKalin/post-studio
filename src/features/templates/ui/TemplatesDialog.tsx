/**
 * Template gallery ('templates' dialog): live previews of built-in and own templates for the chosen
 * format, then a form that asks only for the slots, then one undo step that builds the design.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Pencil, Trash2, Upload } from 'lucide-react';
import { getFormat } from '@/core/formats';
import { activeArtboard, editor, useEditor } from '@/core/store';
import type { AssetMeta } from '@/core/types';
import { downloadBlob } from '@/export/export';
import { useT } from '@/i18n';
import type { BrandTheme } from '@/templates/brand';
import { BUILTIN_TEMPLATES } from '@/templates/builtins';
import { targetSizeFor, templateName, type TargetSize } from '@/templates/engine';
import {
  EMPTY_CONTENT,
  resolveOptions,
  type OptionValue,
  type TemplateContent,
  type TemplateSpec,
} from '@/templates/types';
import { exportTemplatesFile, importTemplatesFile, TEMPLATES_FILE_EXT } from '@/templates/user/archive';
import type { UserTemplateRecord } from '@/templates/user/model';
import { renameTemplate } from '@/templates/user/storage';
import { Dialog, Segmented } from '@/ui/controls';
import { createFromTemplate, templateStore, userSpec, type TempAssets } from '../runtime';
import { FillForm } from './FillForm';
import { useActiveSize, useBrandTheme, useDebounced, useObjectUrl, useTempAssets } from './hooks';
import { safeScratch } from './scratch';
import { ScratchPreview } from './ScratchPreview';
import './templates.css';

type FormatChoice = 'active' | 'ig-square' | 'ig-portrait' | 'ig-story' | 'tg-post';
const FORMAT_CHOICES: { id: FormatChoice; label: string }[] = [
  { id: 'ig-square', label: '1:1' },
  { id: 'ig-portrait', label: '4:5' },
  { id: 'ig-story', label: '9:16' },
  { id: 'tg-post', label: '16:9' },
];

function sizeOf(choice: FormatChoice, active: TargetSize): TargetSize {
  if (choice === 'active') return active;
  const f = getFormat(choice)!;
  return { formatId: f.id, width: f.width, height: f.height };
}

function TemplateCard({
  spec,
  size,
  theme,
  onPick,
}: {
  spec: TemplateSpec;
  size: TargetSize;
  theme: BrandTheme;
  onPick(): void;
}) {
  const t = useT();
  const built = useMemo(
    () => safeScratch(spec, targetSizeFor(spec, size), theme, EMPTY_CONTENT),
    [spec, size, theme],
  );
  const name = templateName(spec);
  const slides = built?.result.artboardIds.length ?? 1;
  return (
    <button type="button" className="ps-tpl-card" onClick={onPick} data-testid={`tpl-card-${spec.id}`}>
      <span className="ps-tpl-card__preview">
        <ScratchPreview doc={built?.doc ?? null} maxWidth={196} maxHeight={196} label={name} />
        {slides > 1 && <span className="ps-tpl-card__badge">{slides}</span>}
      </span>
      <span className="ps-tpl-card__name">{name}</span>
      {spec.descriptionKey && <span className="ps-tpl-card__desc">{t(spec.descriptionKey)}</span>}
    </button>
  );
}

function UserCard({
  rec,
  onPick,
  onChanged,
}: {
  rec: UserTemplateRecord;
  onPick(): void;
  onChanged(): void;
}) {
  const t = useT();
  const url = useObjectUrl(rec.thumbnail);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(rec.name);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="ps-tpl-card ps-tpl-card--user">
      <button type="button" className="ps-tpl-card__hit" onClick={onPick} data-testid={`tpl-user-${rec.id}`}>
        <span className="ps-tpl-card__preview">
          {url ? <img src={url} alt="" /> : <span className="ps-tpl-card__blank" />}
        </span>
      </button>
      {renaming ? (
        <form
          className="ps-tpl-card__rename"
          onSubmit={(e) => {
            e.preventDefault();
            void renameTemplate(templateStore, rec.id, name).then(() => {
              setRenaming(false);
              onChanged();
            });
          }}
        >
          <input
            className="ps-input"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setRenaming(false)}
          />
        </form>
      ) : (
        <span className="ps-tpl-card__name">{rec.name}</span>
      )}
      <span className="ps-tpl-card__desc">
        {rec.width} x {rec.height}
      </span>
      {confirming ? (
        <div className="ps-tpl-card__confirm">
          <span>{t('templates.gallery.confirmDelete', { name: rec.name })}</span>
          <button
            type="button"
            className="ps-btn ps-btn--danger"
            onClick={() => void templateStore.delete(rec.id).then(onChanged)}
          >
            {t('templates.gallery.delete')}
          </button>
          <button type="button" className="ps-btn ps-btn--ghost" onClick={() => setConfirming(false)}>
            {t('io.cancel')}
          </button>
        </div>
      ) : (
        <div className="ps-tpl-card__actions">
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            aria-label={t('templates.gallery.rename')}
            title={t('templates.gallery.rename')}
            onClick={() => setRenaming(true)}
          >
            <Pencil size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            aria-label={t('templates.gallery.delete')}
            title={t('templates.gallery.delete')}
            onClick={() => setConfirming(true)}
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

function MineTab({ onPick }: { onPick(rec: UserTemplateRecord): void }) {
  const t = useT();
  const [list, setList] = useState<UserTemplateRecord[] | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const reload = () =>
    void templateStore.list().then(setList, () => {
      setList([]);
      editor().toast(t('templates.gallery.storageUnavailable'), 'error');
    });
  useEffect(reload, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onImport = async (file: File) => {
    try {
      const recs = await importTemplatesFile(file);
      for (const r of recs) await templateStore.put(r);
      editor().toast(t('templates.gallery.imported', { count: recs.length }), 'success');
      reload();
    } catch {
      editor().toast(t('templates.gallery.importFailed'), 'error');
    }
  };

  return (
    <div className="ps-tpl-mine">
      <div className="ps-tpl-mine__bar">
        <button type="button" className="ps-btn" onClick={() => fileInput.current?.click()}>
          <Upload size={15} aria-hidden="true" />
          {t('templates.gallery.import')}
        </button>
        <button
          type="button"
          className="ps-btn"
          disabled={!list?.length}
          onClick={() =>
            void exportTemplatesFile(list ?? []).then((blob) =>
              downloadBlob(blob, `poststudio-templates${TEMPLATES_FILE_EXT}`),
            )
          }
        >
          <Download size={15} aria-hidden="true" />
          {t('templates.gallery.export')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={`${TEMPLATES_FILE_EXT},application/zip`}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onImport(f);
          }}
        />
      </div>
      {list && !list.length && <p className="ps-tpl-empty">{t('templates.gallery.emptyMine')}</p>}
      <div className="ps-tpl-grid">
        {list?.map((rec) => (
          <UserCard key={rec.id} rec={rec} onPick={() => onPick(rec)} onChanged={reload} />
        ))}
      </div>
    </div>
  );
}

interface Picked {
  spec: TemplateSpec;
  record?: UserTemplateRecord;
}

function FillView({
  picked,
  size,
  sizeChosen,
  theme,
  temp,
  onBack,
}: {
  picked: Picked;
  size: TargetSize;
  sizeChosen: boolean;
  theme: BrandTheme;
  temp: TempAssets;
  onBack(): void;
}) {
  const t = useT();
  const { spec } = picked;
  const [options, setOptions] = useState<Record<string, OptionValue>>(() => resolveOptions(spec));
  const [text, setText] = useState<Record<string, string>>(() => spec.defaults(resolveOptions(spec)));
  const [photos, setPhotos] = useState<Record<string, AssetMeta>>({});
  const [busyPhoto, setBusyPhoto] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const activeHasContent = useEditor((s) => activeArtboard(s).children.length > 0);

  const content = useMemo<TemplateContent>(() => ({ text, photos, options }), [text, photos, options]);
  const debounced = useDebounced(content, 180);
  const target = targetSizeFor(spec, size);
  const built = useMemo(
    () => safeScratch(spec, target, theme, debounced),
    [spec, target.formatId, target.width, target.height, theme, debounced],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const name = templateName(spec);

  const setOption = (key: string, v: OptionValue) => {
    const next = resolveOptions(spec, { ...options, [key]: v });
    setOptions(next);
    // New slots (more carousel tips) get their default copy.
    const defs = spec.defaults(next);
    setText((cur) => ({ ...defs, ...cur }));
  };

  const setPhoto = async (key: string, file: File | null) => {
    const old = photos[key];
    if (!file) {
      setPhotos(({ [key]: _, ...rest }) => rest);
      if (old && temp.has(old.id)) temp.release([old.id]);
      return;
    }
    setBusyPhoto(key);
    try {
      const meta = await temp.add(file, file.name.replace(/\.[^.]+$/, ''));
      setPhotos((cur) => ({ ...cur, [key]: meta }));
      if (old && temp.has(old.id)) temp.release([old.id]);
    } catch {
      editor().toast(t('templates.gallery.photoFailed'), 'error');
    } finally {
      setBusyPhoto(null);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      const real = picked.record ? await userSpec(picked.record, true) : spec;
      await createFromTemplate(real, content, { size: sizeChosen ? size : null, temp });
      editor().setUi({ dialog: null });
    } catch (err) {
      console.warn('[templates] create failed', err);
      editor().toast(t('templates.save.failed'), 'error');
      setCreating(false);
    }
  };

  const activeSize = useActiveSize();
  const willAddArtboard =
    activeHasContent || target.width !== activeSize.width || target.height !== activeSize.height;

  return (
    <Dialog
      title={name}
      width={980}
      onClose={() => editor().setUi({ dialog: null })}
      footer={
        <>
          <button type="button" className="ps-btn ps-btn--ghost" onClick={onBack} disabled={creating}>
            <ArrowLeft size={16} aria-hidden="true" />
            {t('templates.gallery.back')}
          </button>
          <span className="ps-tpl-spacer" />
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            onClick={() => void create()}
            disabled={creating || !!busyPhoto}
            data-testid="tpl-create"
          >
            {creating ? t('templates.gallery.creating') : t('templates.gallery.create')}
          </button>
        </>
      }
    >
      <div className="ps-tpl-fill">
        <div className="ps-tpl-fill__form">
          <h3 className="ps-tpl-h">{t('templates.gallery.fillTitle')}</h3>
          <p className="ps-tpl-muted">{t('templates.gallery.fillHint')}</p>
          <FillForm
            spec={spec}
            options={options}
            onOption={setOption}
            text={text}
            onText={(k, v) => setText((cur) => ({ ...cur, [k]: v }))}
            photos={photos}
            onPhoto={(k, f) => void setPhoto(k, f)}
            busyPhoto={busyPhoto}
          />
        </div>
        <div className="ps-tpl-fill__preview">
          <ScratchPreview
            doc={built?.doc ?? null}
            maxWidth={400}
            maxHeight={480}
            label={name}
            className="ps-tpl-shadow"
          />
          {built && built.result.artboardIds.length > 1 && (
            <div className="ps-tpl-strip">
              {built.result.artboardIds.slice(1, 6).map((id) => (
                <ScratchPreview
                  key={id}
                  doc={built.doc}
                  artboardId={id}
                  maxWidth={72}
                  maxHeight={90}
                  className="ps-tpl-shadow"
                />
              ))}
            </div>
          )}
          {willAddArtboard && <p className="ps-tpl-muted">{t('templates.gallery.newArtboard')}</p>}
        </div>
      </div>
    </Dialog>
  );
}

export default function TemplatesDialog() {
  const t = useT();
  const theme = useBrandTheme();
  const active = useActiveSize();
  const temp = useTempAssets();
  const [tab, setTab] = useState<'builtin' | 'mine'>('builtin');
  const [format, setFormat] = useState<FormatChoice>('active');
  const [picked, setPicked] = useState<Picked | null>(null);
  const size = useMemo(() => sizeOf(format, active), [format, active]);

  if (picked) {
    return (
      <FillView
        picked={picked}
        size={size}
        sizeChosen={format !== 'active'}
        theme={theme}
        temp={temp}
        onBack={() => setPicked(null)}
      />
    );
  }

  const currentLabel = t('templates.gallery.currentFormat', { w: active.width ?? 0, h: active.height ?? 0 });
  return (
    <Dialog title={t('templates.gallery.title')} width={980} onClose={() => editor().setUi({ dialog: null })}>
      <div className="ps-tpl-toolbar">
        <Segmented<'builtin' | 'mine'>
          label={t('templates.gallery.title')}
          value={tab}
          options={[
            { value: 'builtin', label: t('templates.gallery.builtIn') },
            { value: 'mine', label: t('templates.gallery.mine') },
          ]}
          onChange={setTab}
        />
        {tab === 'builtin' && (
          <Segmented<FormatChoice>
            label={t('templates.gallery.formatLabel')}
            value={format}
            options={[
              { value: 'active', label: currentLabel },
              ...FORMAT_CHOICES.map((f) => ({ value: f.id, label: f.label })),
            ]}
            onChange={setFormat}
          />
        )}
      </div>
      {tab === 'builtin' ? (
        <div className="ps-tpl-grid">
          {BUILTIN_TEMPLATES.map((spec) => (
            <TemplateCard
              key={spec.id}
              spec={spec}
              size={size}
              theme={theme}
              onPick={() => setPicked({ spec })}
            />
          ))}
        </div>
      ) : (
        <MineTab
          onPick={(rec) => void userSpec(rec, false).then((spec) => setPicked({ spec, record: rec }))}
        />
      )}
    </Dialog>
  );
}
