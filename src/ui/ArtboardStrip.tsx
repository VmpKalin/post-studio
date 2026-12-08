import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { onAssetsChanged } from '@/core/assets';
import { useEditor } from '@/core/store';
import type { Artboard, PostDocument } from '@/core/types';
import { prepareArtboard, renderArtboard } from '@/render';
import { useT } from '@/i18n';
import { Tooltip, withKeys } from './controls';
import {
  addArtboardSameFormat,
  deleteArtboardById,
  duplicateArtboardById,
  moveArtboard,
  renameArtboard,
} from './commands';
import './ArtboardStrip.css';

const THUMB_H = 56;
const THROTTLE_MS = 500;

function assetKeyOf(doc: PostDocument, ab: Artboard): string {
  const ids = new Set<string>();
  if (ab.background.type === 'image-blur') ids.add(ab.background.assetId);
  for (const l of Object.values(doc.layers))
    if (l.artboardId === ab.id && l.type === 'image') ids.add(l.assetId);
  return [...ids].sort().join(',');
}

/** Small canvas preview, redrawn at most every 500 ms while the document changes. */
function Thumb({ ab }: { ab: Artboard }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const doc = useEditor((s) => s.doc);
  const tick = useEditor((s) => s.renderTick);
  const [asyncTick, setAsyncTick] = useState(0);
  const last = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef<PostDocument>(doc);
  latest.current = doc;
  const w = Math.max(20, Math.round((THUMB_H * ab.width) / ab.height));

  // Decode proxies for images on this artboard (other artboards are not prepared by the canvas view).
  const assetKey = assetKeyOf(doc, ab);
  useEffect(() => {
    void prepareArtboard(latest.current, ab.id, 'proxy').catch(() => undefined);
  }, [assetKey, ab.id]);

  useEffect(() => {
    const draw = () => {
      timer.current = undefined;
      last.current = performance.now();
      const c = ref.current;
      const d = latest.current;
      const target = d.artboards.find((a) => a.id === ab.id);
      if (!c || !target) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.round(w * dpr);
      c.height = Math.round(THUMB_H * dpr);
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height);
      try {
        renderArtboard(ctx, d, ab.id, {
          scale: c.width / target.width,
          quality: 'proxy',
          onAsyncReady: () => setAsyncTick((n) => n + 1),
        });
      } catch {
        /* a bad layer must not break the strip; the next change redraws */
      }
    };
    const since = performance.now() - last.current;
    if (since >= THROTTLE_MS) draw();
    else if (timer.current === undefined) timer.current = window.setTimeout(draw, THROTTLE_MS - since);
  }, [doc, tick, asyncTick, ab.id, w]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <canvas
      ref={ref}
      className="ps-ui-strip__canvas"
      style={{ width: w, height: THUMB_H }}
      aria-hidden="true"
    />
  );
}

function DeleteButton({ id, disabled }: { id: string; disabled: boolean }) {
  const t = useT();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const tm = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(tm);
  }, [armed]);
  return (
    <button
      type="button"
      className={`ps-ui-strip__mini ${armed ? 'is-armed' : ''}`}
      disabled={disabled}
      aria-label={armed ? t('ui.strip.confirmDelete') : t('ui.strip.delete')}
      title={armed ? t('ui.strip.confirmDelete') : t('ui.strip.delete')}
      onBlur={() => setArmed(false)}
      onClick={(e) => {
        e.stopPropagation();
        if (armed) deleteArtboardById(id);
        else setArmed(true);
      }}
    >
      <Trash2 size={13} />
      {armed && <span>{t('ui.strip.confirmShort')}</span>}
    </button>
  );
}

function NameLabel({ ab }: { ab: Artboard }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(ab.name);
  if (editing)
    return (
      <input
        className="ps-input ps-ui-strip__rename"
        autoFocus
        value={v}
        onFocus={(e) => e.currentTarget.select()}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (v.trim() && v !== ab.name) renameArtboard(ab.id, v);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.preventDefault();
            setV(ab.name);
            setEditing(false);
          }
        }}
      />
    );
  return (
    <span
      className="ps-ui-strip__name"
      title={ab.name}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setV(ab.name);
        setEditing(true);
      }}
    >
      {ab.name}
    </span>
  );
}

/** Bottom strip: all artboards with previews; activate, add, duplicate, delete, drag to reorder. */
export function ArtboardStrip() {
  const t = useT();
  const artboards = useEditor((s) => s.doc.artboards);
  const active = useEditor((s) => s.activeArtboardId);
  const setActive = useEditor((s) => s.setActiveArtboard);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  useEffect(() => onAssetsChanged(() => useEditor.getState().bumpRender()), []);

  const onDragOver = (e: DragEvent, i: number) => {
    if (!dragId) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setDropAt(e.clientX < r.left + r.width / 2 ? i : i + 1);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (dragId && dropAt !== null) {
      const from = artboards.findIndex((a) => a.id === dragId);
      const to = dropAt > from ? dropAt - 1 : dropAt;
      if (to !== from) moveArtboard(dragId, to);
    }
    setDragId(null);
    setDropAt(null);
  };

  return (
    <div
      className="ps-ui-strip"
      role="listbox"
      aria-label={t('ui.strip.label')}
      aria-orientation="horizontal"
    >
      {artboards.map((ab, i) => {
        const isActive = ab.id === active;
        return (
          <div
            key={ab.id}
            role="option"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            draggable
            className={[
              'ps-ui-strip__item',
              isActive ? 'is-active' : '',
              dropAt === i && dragId ? 'is-drop-before' : '',
              dropAt === i + 1 && dragId && i === artboards.length - 1 ? 'is-drop-after' : '',
            ].join(' ')}
            onClick={() => setActive(ab.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                e.stopPropagation();
                const d = e.key === 'ArrowRight' ? 1 : -1;
                if (e.altKey) moveArtboard(ab.id, i + d);
                else {
                  const next = artboards[i + d];
                  if (next) setActive(next.id);
                }
                requestAnimationFrame(() =>
                  (document.querySelector('.ps-ui-strip__item.is-active') as HTMLElement | null)?.focus(),
                );
              }
            }}
            onDragStart={(e) => {
              setDragId(ab.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', ab.id);
            }}
            onDragOver={(e) => onDragOver(e, i)}
            onDrop={onDrop}
            onDragEnd={() => {
              setDragId(null);
              setDropAt(null);
            }}
          >
            <div className="ps-ui-strip__preview">
              <Thumb ab={ab} />
              <div className="ps-ui-strip__tools">
                <button
                  type="button"
                  className="ps-ui-strip__mini"
                  aria-label={t('ui.strip.duplicate')}
                  title={t('ui.strip.duplicate')}
                  onClick={(e) => {
                    e.stopPropagation();
                    duplicateArtboardById(ab.id);
                  }}
                >
                  <Copy size={13} />
                </button>
                <DeleteButton id={ab.id} disabled={artboards.length <= 1} />
              </div>
            </div>
            <div className="ps-ui-strip__meta">
              <NameLabel ab={ab} />
              <span className="ps-ui-strip__size">
                {ab.width} × {ab.height}
              </span>
            </div>
          </div>
        );
      })}
      <Tooltip label={t('ui.strip.add')} keys="shift+mod+n" side="top">
        <button
          type="button"
          className="ps-ui-strip__add"
          aria-label={withKeys(t('ui.strip.add'), 'shift+mod+n')}
          onClick={addArtboardSameFormat}
        >
          <Plus size={18} />
        </button>
      </Tooltip>
    </div>
  );
}
