/**
 * Edit actions on the selection (delete, duplicate, group, order, flip, nudge) and their shortcuts.
 * Exported so the toolbar / properties panel / context menus can call the same functions.
 */
import type { Draft } from 'immer';
import { getArtboard } from '@/core/doc';
import {
  duplicateLayers,
  groupLayers,
  removeLayers,
  reorderLayer,
  syncGroupBounds,
  translateLayers,
  ungroup,
  type ReorderTo,
} from '@/core/ops';
import { registerShortcut } from '@/core/shortcuts';
import { activeArtboard, useEditor } from '@/core/store';
import type { Id, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import { canvasUi, setCanvasUi } from './canvasStore';
import { centerOf, normalizeDeg } from './geometry';
import { editableIds, leafIds, selectionFrame, withDescendants } from './selection';
import { beginTextEdit } from './textEdit';
import { copySelection, cutSelection, installClipboard } from './clipboard';

const S = () => useEditor.getState();

export function deleteSelection(): boolean {
  const s = S();
  const ids = editableIds(s.doc, s.selection);
  if (!ids.length) return false;
  s.apply(t('editor.history.delete'), (d) => removeLayers(d, ids));
  s.select([]);
  return true;
}

export function duplicateSelection(offset = 20): boolean {
  const s = S();
  if (!s.selection.length) return false;
  let ids: Id[] = [];
  s.apply(t('editor.history.duplicate'), (d) => {
    ids = duplicateLayers(d, s.selection, { offset: { x: offset, y: offset } });
    syncGroupBounds(d, withDescendants(d as PostDocument, ids));
  });
  s.select(ids);
  return true;
}

export function selectAll(): boolean {
  const s = S();
  const ab = activeArtboard(s);
  const entered = canvasUi().enteredGroupId;
  const g = entered ? s.doc.layers[entered] : null;
  const list = g && g.type === 'group' ? g.children : ab.children;
  s.select(
    list.filter((id) => {
      const l = s.doc.layers[id];
      return !!l && l.visible && !l.locked;
    }),
  );
  return true;
}

export function clearSelection(): boolean {
  const s = S();
  const entered = canvasUi().enteredGroupId;
  if (entered) {
    setCanvasUi({ enteredGroupId: null });
    s.select(s.doc.layers[entered] ? [entered] : []);
    return true;
  }
  if (!s.selection.length) return false;
  s.select([]);
  return true;
}

export function groupSelection(): boolean {
  const s = S();
  if (s.selection.length < 2) return false;
  let gid: Id | null = null;
  s.apply(t('editor.history.group'), (d) => {
    gid = groupLayers(d, s.selection);
  });
  if (gid) s.select([gid]);
  else s.toast(t('editor.errors.groupParent'), 'error');
  return !!gid;
}

export function ungroupSelection(): boolean {
  const s = S();
  const groups = s.selection.filter((id) => s.doc.layers[id]?.type === 'group');
  if (!groups.length) return false;
  const out: Id[] = s.selection.filter((id) => !groups.includes(id));
  s.apply(t('editor.history.ungroup'), (d) => {
    for (const g of groups) out.push(...ungroup(d, g));
  });
  if (groups.includes(canvasUi().enteredGroupId ?? '')) setCanvasUi({ enteredGroupId: null });
  s.select(out);
  return true;
}

export function reorderSelection(to: ReorderTo): boolean {
  const s = S();
  if (!s.selection.length) return false;
  // Keep relative order: when moving up / to top process the topmost first, otherwise bottom first.
  const doc = s.doc;
  const indexOf = (id: Id) => {
    const l = doc.layers[id]!;
    const sibs = l.parentId
      ? ((doc.layers[l.parentId] as { children?: Id[] } | undefined)?.children ?? [])
      : (getArtboard(doc, l.artboardId)?.children ?? []);
    return sibs.indexOf(id);
  };
  const ids = s.selection.filter((id) => doc.layers[id]);
  ids.sort((a, b) => indexOf(a) - indexOf(b));
  if (to === 'up' || to === 'bottom') ids.reverse();
  s.apply(t(`editor.history.order.${to}`), (d) => {
    for (const id of ids) reorderLayer(d, id, to);
  });
  return true;
}

/** Mirror the selection horizontally ('x') or vertically ('y') around its center. */
export function flipSelection(axis: 'x' | 'y'): boolean {
  const s = S();
  const ids = editableIds(s.doc, s.selection);
  const frame = selectionFrame(s.doc, ids);
  if (!frame) return false;
  const c = centerOf(frame.box);
  const leaves = leafIds(s.doc, ids);
  s.apply(t(axis === 'x' ? 'editor.history.flipH' : 'editor.history.flipV'), (d) => {
    for (const id of leaves) {
      const l = d.layers[id];
      if (!l) continue;
      const tr = l.transform;
      if (!frame.single) {
        const lc = centerOf(tr);
        if (axis === 'x') tr.x = 2 * c.x - lc.x - tr.width / 2;
        else tr.y = 2 * c.y - lc.y - tr.height / 2;
      }
      tr.rotation = normalizeDeg(-tr.rotation);
      if (axis === 'x') tr.flipX = !tr.flipX;
      else tr.flipY = !tr.flipY;
    }
    syncGroupBounds(d as Draft<PostDocument>, withDescendants(d as PostDocument, ids));
  });
  return true;
}

export function nudgeSelection(dx: number, dy: number): boolean {
  const s = S();
  const ids = editableIds(s.doc, s.selection);
  if (!ids.length) return false;
  s.apply(
    t('editor.history.move'),
    (d) => {
      translateLayers(d, ids, dx, dy);
      syncGroupBounds(d, withDescendants(d as PostDocument, ids));
    },
    { mergeKey: 'nudge' },
  );
  return true;
}

/** Enter: edit the selected text layer. */
export function editSelection(): boolean {
  const s = S();
  if (s.selection.length !== 1) return false;
  const l = s.doc.layers[s.selection[0]!];
  if (l?.type === 'text') return beginTextEdit(l.id);
  if (l?.type === 'image') {
    s.setTool('crop');
    return true;
  }
  return false;
}

let registered = false;

export function registerEditShortcuts(): void {
  if (registered) return;
  registered = true;
  installClipboard();
  const edit = 'shortcutGroups.edit';
  const layers = 'shortcutGroups.layers';
  /** Shortcuts never act while a dialog is open. */
  const guard =
    (fn: (e: KeyboardEvent) => boolean | void) =>
    (e: KeyboardEvent): boolean | void => {
      if (S().ui.dialog) return false;
      return fn(e);
    };

  registerShortcut({
    id: 'edit.delete',
    keys: ['delete'],
    labelKey: 'editor.actions.delete',
    groupKey: edit,
    run: guard(() => deleteSelection()),
  });
  registerShortcut({
    id: 'edit.duplicate',
    keys: ['mod+d'],
    labelKey: 'editor.actions.duplicate',
    groupKey: edit,
    run: guard(() => duplicateSelection()),
  });
  registerShortcut({
    id: 'edit.selectAll',
    keys: ['mod+a'],
    labelKey: 'editor.actions.selectAll',
    groupKey: edit,
    run: guard(() => selectAll()),
  });
  registerShortcut({
    id: 'edit.deselect',
    keys: ['escape'],
    labelKey: 'editor.actions.deselect',
    groupKey: edit,
    run: guard(() => clearSelection()),
  });
  registerShortcut({
    id: 'edit.enter',
    keys: ['enter'],
    labelKey: 'editor.actions.editLayer',
    groupKey: edit,
    run: guard(() => (S().activeToolId === 'select' ? editSelection() : false)),
  });
  registerShortcut({
    id: 'edit.copy',
    keys: ['mod+c'],
    labelKey: 'editor.actions.copy',
    groupKey: edit,
    // Returns false so the native "copy" event still fires (it carries the clipboard marker).
    run: guard(() => {
      copySelection();
      return false;
    }),
  });
  registerShortcut({
    id: 'edit.cut',
    keys: ['mod+x'],
    labelKey: 'editor.actions.cut',
    groupKey: edit,
    run: guard(() => {
      cutSelection();
      return false;
    }),
  });
  registerShortcut({
    id: 'edit.paste',
    keys: ['mod+v'],
    labelKey: 'editor.actions.paste',
    groupKey: edit,
    // Listed for the cheat sheet only: pasting is handled by the window "paste" event.
    run: () => false,
  });
  registerShortcut({
    id: 'edit.flipH',
    keys: ['shift+h'],
    labelKey: 'editor.actions.flipH',
    groupKey: edit,
    run: guard(() => flipSelection('x')),
  });
  registerShortcut({
    id: 'edit.flipV',
    keys: ['shift+v'],
    labelKey: 'editor.actions.flipV',
    groupKey: edit,
    run: guard(() => flipSelection('y')),
  });

  const nudge = (step: number) =>
    guard((e) => {
      const k = e.key.toLowerCase();
      const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
      const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
      return nudgeSelection(dx, dy);
    });
  registerShortcut({
    id: 'edit.nudge',
    keys: ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'],
    labelKey: 'editor.actions.nudge',
    groupKey: edit,
    run: nudge(1),
  });
  registerShortcut({
    id: 'edit.nudge10',
    keys: ['shift+arrowleft', 'shift+arrowright', 'shift+arrowup', 'shift+arrowdown'],
    labelKey: 'editor.actions.nudge10',
    groupKey: edit,
    run: nudge(10),
  });

  registerShortcut({
    id: 'layers.group',
    keys: ['mod+g'],
    labelKey: 'editor.actions.group',
    groupKey: layers,
    run: guard(() => groupSelection()),
  });
  registerShortcut({
    id: 'layers.ungroup',
    keys: ['shift+mod+g'],
    labelKey: 'editor.actions.ungroup',
    groupKey: layers,
    run: guard(() => ungroupSelection()),
  });
  registerShortcut({
    id: 'layers.forward',
    keys: ['mod+]'],
    labelKey: 'editor.actions.forward',
    groupKey: layers,
    run: guard((e) => reorderSelection(e.shiftKey ? 'top' : 'up')),
  });
  registerShortcut({
    id: 'layers.backward',
    keys: ['mod+['],
    labelKey: 'editor.actions.backward',
    groupKey: layers,
    run: guard((e) => reorderSelection(e.shiftKey ? 'bottom' : 'down')),
  });
  // With Shift the browser reports "}" / "{" on most layouts; keep both spellings.
  registerShortcut({
    id: 'layers.toFront',
    keys: ['shift+mod+]', 'mod+}'],
    labelKey: 'editor.actions.toFront',
    groupKey: layers,
    run: guard(() => reorderSelection('top')),
  });
  registerShortcut({
    id: 'layers.toBack',
    keys: ['shift+mod+[', 'mod+{'],
    labelKey: 'editor.actions.toBack',
    groupKey: layers,
    run: guard(() => reorderSelection('bottom')),
  });
}
