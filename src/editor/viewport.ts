/**
 * Viewport math (zoom / pan) and view shortcuts.
 * viewport.zoom = screen px per artboard px; panX / panY = CSS px offset of the artboard origin.
 */
import { activeArtboard, useEditor, type Viewport } from '@/core/store';
import { registerShortcut } from '@/core/shortcuts';
import type { Point } from '@/core/types';
import { canvasUi } from './canvasStore';

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;
const ZOOM_STEPS = [0.05, 0.1, 0.125, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Viewport that fits a w x h artboard into a view of the given size with padding. */
export function fitViewport(
  ab: { width: number; height: number },
  view: { width: number; height: number },
): Viewport {
  const pad = Math.min(48, Math.max(12, Math.min(view.width, view.height) * 0.06));
  const zoom = clampZoom(
    Math.min((view.width - pad * 2) / ab.width, (view.height - pad * 2) / ab.height) || 1,
  );
  return {
    zoom,
    panX: (view.width - ab.width * zoom) / 2,
    panY: (view.height - ab.height * zoom) / 2,
  };
}

/** Zoom keeping the artboard point under `at` (screen px) in place. */
export function zoomAt(v: Viewport, nextZoom: number, at: Point): Viewport {
  const z = clampZoom(nextZoom);
  const ax = (at.x - v.panX) / v.zoom;
  const ay = (at.y - v.panY) / v.zoom;
  return { zoom: z, panX: at.x - ax * z, panY: at.y - ay * z };
}

function viewCenter(): Point {
  const { width, height } = canvasUi().size;
  return { x: width / 2, y: height / 2 };
}

export function fitToScreen(): void {
  const size = canvasUi().size;
  if (!size.width || !size.height) return;
  useEditor.getState().setViewport(fitViewport(activeArtboard(), size));
}

export function zoomTo(z: number, at: Point = viewCenter()): void {
  const s = useEditor.getState();
  s.setViewport(zoomAt(s.viewport, z, at));
}

export function zoomStep(dir: 1 | -1, at?: Point): void {
  const z = useEditor.getState().viewport.zoom;
  const next =
    dir > 0
      ? (ZOOM_STEPS.find((s) => s > z * 1.01) ?? MAX_ZOOM)
      : ([...ZOOM_STEPS].reverse().find((s) => s < z / 1.01) ?? MIN_ZOOM);
  zoomTo(next, at);
}

export function panBy(dx: number, dy: number): void {
  const s = useEditor.getState();
  s.setViewport({ panX: s.viewport.panX + dx, panY: s.viewport.panY + dy });
}

let registered = false;

export function registerViewShortcuts(): void {
  if (registered) return;
  registered = true;
  const group = 'shortcutGroups.view';
  const noDialog = () => !useEditor.getState().ui.dialog;
  registerShortcut({
    id: 'view.fit',
    // Shift+1 arrives as "!" (the shortcut registry uses the produced character for symbols).
    keys: ['mod+0', 'shift+1', '!'],
    labelKey: 'editor.zoom.fit',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      fitToScreen();
    },
  });
  registerShortcut({
    id: 'view.actual',
    keys: ['mod+1'],
    labelKey: 'editor.zoom.actual',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      zoomTo(1);
    },
  });
  registerShortcut({
    id: 'view.zoomIn',
    keys: ['mod+=', 'mod++'],
    labelKey: 'editor.zoom.in',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      zoomStep(1);
    },
  });
  registerShortcut({
    id: 'view.zoomOut',
    keys: ['mod+-'],
    labelKey: 'editor.zoom.out',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      zoomStep(-1);
    },
  });
  registerShortcut({
    id: 'view.rulers',
    keys: ['shift+r'],
    labelKey: 'editor.view.rulers',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      const s = useEditor.getState();
      s.setUi({ showRulers: !s.ui.showRulers });
    },
  });
  registerShortcut({
    id: 'view.safeZones',
    keys: ['shift+z'],
    labelKey: 'editor.view.safeZones',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      const s = useEditor.getState();
      s.setUi({ showSafeZones: !s.ui.showSafeZones });
    },
  });
  registerShortcut({
    id: 'view.snapping',
    keys: ['mod+;'],
    labelKey: 'editor.view.snapping',
    groupKey: group,
    run: () => {
      if (!noDialog()) return false;
      const s = useEditor.getState();
      s.setUi({ snapping: !s.ui.snapping });
    },
  });
}
