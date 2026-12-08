/** Shared UI blocks of the image tools panels: job progress, palette, title placement, contrast list. */
import { useEffect, useMemo, useState } from 'react';
import { Check, LoaderCircle, SquareDashed, TriangleAlert, Type, X } from 'lucide-react';
import { getArtboard } from '@/core/doc';
import { editor, useEditor } from '@/core/store';
import type { Id } from '@/core/types';
import { useT } from '@/i18n';
import { paletteGradients } from '@/smart/color';
import { applyAllFixes, applyContrastFix, checkArtboardContrast, type ContrastRow } from './contrastCheck';
import { gradientFill, paletteFor, paletteSource, setArtboardBackground, setTextColor } from './palette';
import { scopeKey, setSuggestion, useImageTools, type Job } from './state';
import { placeTitle, suggestTitle } from './title';
import './imagetools.css';

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** Progress line for a running background removal / upscale. */
export function JobStatus({ job }: { job: Job }) {
  const t = useT();
  const label =
    job.phase === 'download'
      ? t('imagetools.job.download', { pct: pct(job.progress ?? 0) })
      : job.phase === 'process' && job.progress !== null
        ? t('imagetools.job.processPct', { pct: pct(job.progress) })
        : t(`imagetools.job.${job.phase}`);
  return (
    <div className="ps-feat-it__job" role="status" aria-live="polite">
      <div className="ps-feat-it__jobrow">
        <LoaderCircle size={14} className="ps-feat-it__spin" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="ps-feat-it__bar" aria-hidden="true">
        <div
          className={`ps-feat-it__barfill${job.progress === null ? ' ps-feat-it__barfill--indet' : ''}`}
          style={job.progress === null ? undefined : { width: pct(job.progress) }}
        />
      </div>
    </div>
  );
}

/** Palette of an image source (cached). Null while loading, [] when there is no image. */
export function usePalette(artboardId: Id, layerId?: Id | null): string[] | null {
  // Select a primitive key (a fresh object per call would re-render forever).
  const key = useEditor((s) => {
    const src = paletteSource(s.doc, artboardId, layerId);
    return src ? `${src.assetId}|${src.crop.x}|${src.crop.y}|${src.crop.width}|${src.crop.height}` : '';
  });
  const [state, setState] = useState<{ key: string; colors: string[] } | null>(null);
  useEffect(() => {
    const src = key ? paletteSource(editor().doc, artboardId, layerId) : null;
    if (!src) return;
    let alive = true;
    paletteFor(src.assetId, src.crop).then(
      (colors) => alive && setState({ key, colors }),
      () => alive && setState({ key, colors: [] }),
    );
    return () => {
      alive = false;
    };
  }, [key, artboardId, layerId]);
  if (!key) return [];
  return state?.key === key ? state.colors : null;
}

/** Palette swatches: artboard background (solid / gradient) or, with textLayerId, the text color. */
export function PaletteBlock({
  artboardId,
  layerId,
  textLayerId,
}: {
  artboardId: Id;
  layerId?: Id | null;
  textLayerId?: Id;
}) {
  const t = useT();
  const colors = usePalette(artboardId, layerId);
  const gradients = useMemo(() => (colors ? paletteGradients(colors) : []), [colors]);
  if (colors === null) return <p className="ps-ui-props__note">{t('imagetools.palette.loading')}</p>;
  if (!colors.length) return <p className="ps-ui-props__note">{t('imagetools.palette.noImage')}</p>;
  const pick = (c: string) =>
    textLayerId
      ? setTextColor(textLayerId, c)
      : setArtboardBackground(artboardId, { type: 'solid', color: c });
  return (
    <div className="ps-feat-it__palette">
      <span className="ps-label">
        {textLayerId ? t('imagetools.palette.asText') : t('imagetools.palette.asBackground')}
      </span>
      <div className="ps-feat-it__swatches" role="group" aria-label={t('imagetools.palette.title')}>
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            className="ps-feat-it__swatch"
            style={{ background: c }}
            title={c}
            aria-label={t(textLayerId ? 'imagetools.palette.useText' : 'imagetools.palette.useBg', {
              color: c,
            })}
            onClick={() => pick(c)}
          />
        ))}
      </div>
      {!textLayerId && gradients.length > 0 && (
        <>
          <span className="ps-label">{t('imagetools.palette.gradients')}</span>
          <div className="ps-feat-it__swatches" role="group" aria-label={t('imagetools.palette.gradients')}>
            {gradients.map((g) => (
              <button
                key={`${g.from}${g.to}`}
                type="button"
                className="ps-feat-it__swatch ps-feat-it__swatch--wide"
                style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}
                aria-label={t('imagetools.palette.useGradient', { from: g.from, to: g.to })}
                title={`${g.from} - ${g.to}`}
                onClick={() => setArtboardBackground(artboardId, gradientFill(g))}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** "Find a calm place" + preview of the suggested box + "Place title here". */
export function TitlePlacement({
  artboardId,
  scopeLayerId = null,
  targetLayerId,
}: {
  artboardId: Id;
  scopeLayerId?: Id | null;
  targetLayerId?: Id;
}) {
  const t = useT();
  const key = scopeKey(artboardId, targetLayerId ?? scopeLayerId);
  const busy = useImageTools((s) => s.suggesting === key);
  const suggestion = useImageTools((s) => {
    const g = s.suggestion;
    if (!g || g.artboardId !== artboardId || g.scopeLayerId !== scopeLayerId) return null;
    if (targetLayerId && g.targetLayerId !== targetLayerId) return null;
    return g;
  });
  const ab = useEditor((s) => getArtboard(s.doc, artboardId));
  const targetName = useEditor((s) => {
    const id = suggestion?.targetLayerId;
    const l = id ? s.doc.layers[id] : null;
    return l?.type === 'text' ? l.name : null;
  });
  const [error, setError] = useState<string | null>(null);
  if (!ab) return null;

  const run = () => {
    setError(null);
    suggestTitle(artboardId, scopeLayerId, targetLayerId).then(
      (s) => !s && setError(t('imagetools.title.none')),
      (err: unknown) => {
        console.warn('[title]', err);
        setError(t('imagetools.title.failed'));
      },
    );
  };

  return (
    <div className="ps-feat-it__title">
      <p className="ps-ui-props__note">{t('imagetools.title.hint')}</p>
      {suggestion && (
        <div
          className="ps-feat-it__preview"
          style={{ aspectRatio: `${suggestion.previewWidth} / ${suggestion.previewHeight}` }}
        >
          <img src={suggestion.previewUrl} alt="" draggable={false} />
          <div
            className="ps-feat-it__box"
            style={{
              left: `${(suggestion.rect.x / ab.width) * 100}%`,
              top: `${(suggestion.rect.y / ab.height) * 100}%`,
              width: `${(suggestion.rect.width / ab.width) * 100}%`,
              height: `${(suggestion.rect.height / ab.height) * 100}%`,
              color: suggestion.color,
              background: suggestion.pill,
            }}
            aria-label={t('imagetools.title.boxLabel')}
          >
            Aa
          </div>
        </div>
      )}
      {suggestion && (
        <p className="ps-ui-props__note">
          {t(
            suggestion.calmness >= 0.66
              ? 'imagetools.title.calmHigh'
              : suggestion.calmness >= 0.33
                ? 'imagetools.title.calmMid'
                : 'imagetools.title.calmLow',
          )}{' '}
          {targetName ? t('imagetools.title.willMove', { name: targetName }) : t('imagetools.title.willAdd')}
        </p>
      )}
      {error && <p className="ps-ui-props__note">{error}</p>}
      <div className="ps-row">
        {suggestion ? (
          <>
            <button
              type="button"
              className="ps-btn ps-btn--primary ps-feat-it__grow"
              data-testid="imagetools-place-title"
              onClick={() => placeTitle(suggestion)}
            >
              <Type size={15} aria-hidden="true" />
              {t('imagetools.title.place')}
            </button>
            <button
              type="button"
              className="ps-btn ps-btn--icon"
              aria-label={t('imagetools.title.dismiss')}
              title={t('imagetools.title.dismiss')}
              onClick={() => setSuggestion(null)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ps-btn ps-feat-it__grow"
            disabled={busy}
            data-testid="imagetools-find-title"
            onClick={run}
          >
            {busy ? (
              <LoaderCircle size={15} className="ps-feat-it__spin" aria-hidden="true" />
            ) : (
              <SquareDashed size={15} aria-hidden="true" />
            )}
            {busy ? t('imagetools.title.searching') : t('imagetools.title.find')}
          </button>
        )}
      </div>
      {suggestion && (
        <button type="button" className="ps-btn ps-btn--ghost ps-feat-it__grow" disabled={busy} onClick={run}>
          {t('imagetools.title.again')}
        </button>
      )}
    </div>
  );
}

/** Live contrast rows of an artboard (re-checked shortly after every change). */
export function useContrastRows(artboardId: Id): ContrastRow[] | null {
  const doc = useEditor((s) => s.doc);
  const [rows, setRows] = useState<{ key: string; rows: ContrastRow[] } | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const src = paletteSource(doc, artboardId);
          const palette = src ? await paletteFor(src.assetId, src.crop).catch(() => []) : [];
          const r = await checkArtboardContrast(doc, artboardId, palette);
          if (alive) setRows({ key: artboardId, rows: r });
        } catch (err) {
          console.warn('[contrast]', err);
          if (alive) setRows({ key: artboardId, rows: [] });
        }
      })();
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [doc, artboardId]);
  return rows?.key === artboardId ? rows.rows : null;
}

function ratioText(r: number): string {
  return `${r >= 10 ? Math.round(r) : r.toFixed(1)}:1`;
}

function Row({ row, showName }: { row: ContrastRow; showName: boolean }) {
  const t = useT();
  return (
    <li className={`ps-feat-it__crow${row.pass ? '' : ' ps-feat-it__crow--fail'}`}>
      <span className="ps-feat-it__cicon" aria-hidden="true">
        {row.pass ? <Check size={14} /> : <TriangleAlert size={14} />}
      </span>
      <span className="ps-feat-it__cname">
        {showName && <span className="ps-feat-it__ctext">{row.name}</span>}
        <span className="ps-feat-it__cratio">
          {t(row.pass ? 'imagetools.contrast.ok' : 'imagetools.contrast.low', {
            ratio: ratioText(row.ratio),
            min: ratioText(row.required),
          })}
        </span>
      </span>
      {!row.pass && (
        <button
          type="button"
          className="ps-btn ps-feat-it__fix"
          title={row.fix.pill ? t('imagetools.contrast.fixPillHint') : undefined}
          onClick={() => applyContrastFix(row)}
        >
          <span
            className="ps-feat-it__dot"
            style={{
              background: row.fix.color,
              boxShadow: row.fix.pill ? `0 0 0 3px ${row.fix.pill}` : undefined,
            }}
            aria-hidden="true"
          />
          {t('imagetools.contrast.fix')}
        </button>
      )}
    </li>
  );
}

/** Contrast status of the artboard's texts, or of one text layer. */
export function ContrastList({ artboardId, onlyLayerId }: { artboardId: Id; onlyLayerId?: Id }) {
  const t = useT();
  const all = useContrastRows(artboardId);
  if (all === null) return <p className="ps-ui-props__note">{t('imagetools.contrast.checking')}</p>;
  const rows = onlyLayerId ? all.filter((r) => r.layerId === onlyLayerId) : all;
  if (!rows.length) return <p className="ps-ui-props__note">{t('imagetools.contrast.noText')}</p>;
  const failing = rows.filter((r) => !r.pass);
  return (
    <div className="ps-feat-it__contrast">
      {!onlyLayerId && (
        <p className="ps-ui-props__note">
          {failing.length
            ? t('imagetools.contrast.summary', { count: failing.length })
            : t('imagetools.contrast.allGood')}
        </p>
      )}
      <ul className="ps-feat-it__clist">
        {rows.map((r) => (
          <Row key={r.layerId} row={r} showName={!onlyLayerId} />
        ))}
      </ul>
      {!onlyLayerId && failing.length > 1 && (
        <button type="button" className="ps-btn ps-feat-it__grow" onClick={() => applyAllFixes(rows)}>
          {t('imagetools.contrast.fixAll')}
        </button>
      )}
    </div>
  );
}
