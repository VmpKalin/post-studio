import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Group,
  Link,
  Lock,
  LockOpen,
  Trash2,
  Ungroup,
} from 'lucide-react';
import { isMac } from '@/core/shortcuts';
import { reorderLayer, updateLayer } from '@/core/ops';
import { editor, useEditor } from '@/core/store';
import type { Id } from '@/core/types';
import { useT } from '@/i18n';
import { deleteSelection, duplicateSelection, groupSelection, ungroupSelection } from '../commands';
import { LayerThumb } from './LayerThumb';
import {
  buildLayerRows,
  isInvalidDrop,
  moveLayersRelative,
  rangeBetween,
  zoneFromFraction,
  type DropZone,
  type LayerRow,
} from './tree';
import './layers.css';

const DRAG_MIME = 'application/x-poststudio-layers';

function toggleLayerFlag(id: Id, flag: 'visible' | 'locked', label: string) {
  const l = editor().doc.layers[id];
  if (!l) return;
  editor().apply(label, (d) => updateLayer(d, id, { [flag]: !l[flag] }));
}

function RenameInput({ initial, onDone }: { initial: string; onDone(v: string | null): void }) {
  const [v, setV] = useState(initial);
  return (
    <input
      className="ps-input ps-ui-layers__rename"
      autoFocus
      value={v}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(v);
        if (e.key === 'Escape') {
          e.preventDefault();
          onDone(null);
        }
      }}
    />
  );
}

/** Layer tree of the active artboard: select, rename, hide, lock, reorder by drag and drop. */
export function LayersPanel() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const abId = useEditor((s) => s.activeArtboardId);
  const selection = useEditor((s) => s.selection);
  const [collapsed, setCollapsed] = useState<Set<Id>>(() => new Set());
  const [renaming, setRenaming] = useState<Id | null>(null);
  const [drop, setDrop] = useState<{ id: Id; zone: DropZone } | null>(null);
  const anchor = useRef<Id | null>(null);
  const dragIds = useRef<Id[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildLayerRows(doc, abId, collapsed), [doc, abId, collapsed]);
  const sel = new Set(selection);
  const selLayers = selection.map((id) => doc.layers[id]).filter(Boolean);
  const canGroup = selLayers.length > 1;
  const canUngroup = selLayers.some((l) => l!.type === 'group');

  const onRowClick = (e: MouseEvent, row: LayerRow) => {
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (e.shiftKey && anchor.current) {
      editor().select(rangeBetween(rows, anchor.current, row.id));
      return;
    }
    if (mod) {
      editor().select(sel.has(row.id) ? selection.filter((x) => x !== row.id) : [...selection, row.id]);
    } else {
      editor().select([row.id]);
    }
    anchor.current = row.id;
  };

  const toggleCollapse = (id: Id) =>
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const rename = (id: Id, v: string | null) => {
    setRenaming(null);
    const name = v?.trim();
    const l = editor().doc.layers[id];
    if (!name || !l || name === l.name) return;
    editor().apply(t('ui.cmd.renameLayer'), (d) => updateLayer(d, id, { name }));
  };

  const focusRow = (i: number) => {
    const el = listRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]')[i];
    el?.focus();
  };

  const onRowKey = (e: KeyboardEvent, row: LayerRow, i: number) => {
    if (renaming) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        e.stopPropagation();
        const up = e.key === 'ArrowUp';
        if (e.altKey) {
          // Move in z-order: up in the list = up in z.
          editor().apply(t('ui.cmd.reorder'), (d) => reorderLayer(d, row.id, up ? 'up' : 'down'));
          return;
        }
        const n = Math.max(0, Math.min(rows.length - 1, i + (up ? -1 : 1)));
        focusRow(n);
        if (e.shiftKey && anchor.current) editor().select(rangeBetween(rows, anchor.current, rows[n]!.id));
        else {
          editor().select([rows[n]!.id]);
          anchor.current = rows[n]!.id;
        }
        return;
      }
      case 'ArrowRight':
      case 'ArrowLeft':
        if (row.layer.type === 'group') {
          e.preventDefault();
          e.stopPropagation();
          const isCollapsed = collapsed.has(row.id);
          if ((e.key === 'ArrowRight') === isCollapsed) toggleCollapse(row.id);
        }
        return;
      case 'Enter':
      case 'F2':
        e.preventDefault();
        e.stopPropagation();
        setRenaming(row.id);
        return;
      case ' ':
        e.preventDefault();
        e.stopPropagation();
        if (mod)
          editor().select(sel.has(row.id) ? selection.filter((x) => x !== row.id) : [...selection, row.id]);
        else editor().select([row.id]);
        return;
    }
  };

  const onDragStart = (e: DragEvent, row: LayerRow) => {
    const ids = sel.has(row.id) ? selection : [row.id];
    if (!sel.has(row.id)) editor().select([row.id]);
    dragIds.current = ids;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DRAG_MIME, ids.join(','));
  };

  const onDragOver = (e: DragEvent, row: LayerRow) => {
    if (!dragIds.current.length) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const zone = zoneFromFraction((e.clientY - r.top) / r.height, row.layer.type === 'group');
    if (isInvalidDrop(editor().doc, dragIds.current, row.id, zone)) {
      setDrop(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (drop?.id !== row.id || drop.zone !== zone) setDrop({ id: row.id, zone });
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const ids = dragIds.current;
    if (drop && ids.length) {
      const target = drop;
      editor().apply(t('ui.cmd.reorder'), (d) => moveLayersRelative(d, ids, target.id, target.zone));
      if (target.zone === 'inside')
        setCollapsed((c) => {
          const n = new Set(c);
          n.delete(target.id);
          return n;
        });
    }
    dragIds.current = [];
    setDrop(null);
  };

  return (
    <div className="ps-ui-layers">
      <div className="ps-ui-layers__head">
        <h3 className="ps-section__title">{t('ui.layers.title')}</h3>
        <div className="ps-ui-layers__actions">
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            disabled={!canGroup}
            aria-label={t('ui.layers.group')}
            title={t('ui.layers.group')}
            onClick={groupSelection}
          >
            <Group size={15} />
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            disabled={!canUngroup}
            aria-label={t('ui.layers.ungroup')}
            title={t('ui.layers.ungroup')}
            onClick={ungroupSelection}
          >
            <Ungroup size={15} />
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon"
            disabled={!selection.length}
            aria-label={t('ui.layers.duplicate')}
            title={t('ui.layers.duplicate')}
            onClick={duplicateSelection}
          >
            <Copy size={15} />
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon ps-btn--danger"
            disabled={!selection.length}
            aria-label={t('ui.layers.delete')}
            title={t('ui.layers.delete')}
            onClick={deleteSelection}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="ps-ui-layers__empty">{t('ui.layers.empty')}</p>
      ) : (
        <div
          ref={listRef}
          className="ps-ui-layers__list"
          role="tree"
          aria-label={t('ui.layers.title')}
          aria-multiselectable="true"
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(null);
          }}
        >
          {rows.map((row, i) => {
            const l = row.layer;
            const selected = sel.has(row.id);
            const dz = drop?.id === row.id ? drop.zone : null;
            return (
              <div
                key={row.id}
                role="treeitem"
                aria-selected={selected}
                aria-level={row.depth + 1}
                aria-expanded={l.type === 'group' ? row.expanded : undefined}
                tabIndex={selected || (i === 0 && !selection.length) ? 0 : -1}
                draggable={renaming !== row.id}
                className={[
                  'ps-ui-layers__row',
                  selected ? 'is-selected' : '',
                  l.visible ? '' : 'is-hidden',
                  dz ? `is-drop-${dz}` : '',
                ].join(' ')}
                style={{ paddingLeft: 6 + row.depth * 16 }}
                onClick={(e) => onRowClick(e, row)}
                onDoubleClick={() => setRenaming(row.id)}
                onKeyDown={(e) => onRowKey(e, row, i)}
                onDragStart={(e) => onDragStart(e, row)}
                onDragOver={(e) => onDragOver(e, row)}
                onDrop={onDrop}
                onDragEnd={() => {
                  dragIds.current = [];
                  setDrop(null);
                }}
              >
                {l.type === 'group' ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="ps-ui-layers__twisty"
                    aria-label={row.expanded ? t('ui.layers.collapse') : t('ui.layers.expand')}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCollapse(row.id);
                    }}
                  >
                    {row.expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                ) : (
                  <span className="ps-ui-layers__twisty" />
                )}
                <LayerThumb layer={l} />
                {renaming === row.id ? (
                  <RenameInput initial={l.name} onDone={(v) => rename(row.id, v)} />
                ) : (
                  <span className="ps-ui-layers__name" title={l.name}>
                    {l.name}
                  </span>
                )}
                {l.linkId && (
                  <span className="ps-ui-layers__link" title={t('ui.props.linkedHint')}>
                    <Link size={12} aria-label={t('ui.props.linked')} />
                  </span>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  className={`ps-ui-layers__flag ${l.locked ? 'is-on' : ''}`}
                  aria-label={l.locked ? t('ui.layers.unlock') : t('ui.layers.lock')}
                  aria-pressed={l.locked}
                  title={l.locked ? t('ui.layers.unlock') : t('ui.layers.lock')}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLayerFlag(row.id, 'locked', l.locked ? t('ui.layers.unlock') : t('ui.layers.lock'));
                  }}
                >
                  {l.locked ? <Lock size={13} /> : <LockOpen size={13} />}
                </button>
                <button
                  type="button"
                  tabIndex={-1}
                  className={`ps-ui-layers__flag ${!l.visible ? 'is-on' : ''}`}
                  aria-label={l.visible ? t('ui.layers.hide') : t('ui.layers.show')}
                  aria-pressed={!l.visible}
                  title={l.visible ? t('ui.layers.hide') : t('ui.layers.show')}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLayerFlag(row.id, 'visible', l.visible ? t('ui.layers.hide') : t('ui.layers.show'));
                  }}
                >
                  {l.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <p className="ps-ui-layers__tip">{t('ui.layers.tip')}</p>
    </div>
  );
}
