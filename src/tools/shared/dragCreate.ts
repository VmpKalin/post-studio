/**
 * Shared "drag to create" behavior for shape / effect tools. While dragging the new layer is a draft
 * (rendered by the canvas, not in the document); on pointer up it is added as one undo step.
 */
import { addLayer } from '@/core/ops';
import { activeArtboard, useEditor } from '@/core/store';
import type { Artboard, Layer, Point, Rect } from '@/core/types';
import type { EditorTool, ToolContext, ToolPointerEvent } from '@/plugins/registry';
import { setCanvasUi } from '@/editor/canvasStore';
import { constrainAngle, constrainRect } from '@/editor/geometry';
import { rafThrottle } from '@/editor/raf';

export interface BuildArgs {
  start: Point;
  end: Point;
  /** Constrained rect (shift = square, alt = from center) for box tools. */
  rect: Rect;
  /** True when the pointer moved beyond the click threshold. */
  dragged: boolean;
  artboard: Artboard;
  e: ToolPointerEvent;
}

export interface DragCreateConfig {
  /** Undo label (already translated at call time). */
  label(): string;
  /** 'rect': shift keeps 1:1, alt draws from center. 'line': shift snaps the angle to 45 degrees. */
  mode: 'rect' | 'line';
  /** Build the layer; return null to create nothing (e.g. a click for region tools). */
  build(a: BuildArgs): Layer | null;
  /** Keep the tool active after creating (otherwise switch to select). */
  stayActive?: boolean;
}

const CLICK_PX = 4;

/** Add a finished layer as one undo step and select it. */
export function commitLayer(layer: Layer, label: string, stayActive = false): void {
  const s = useEditor.getState();
  s.apply(label, (d) => addLayer(d, layer));
  s.select([layer.id]);
  if (!stayActive) s.setTool('select');
}

export function dragCreateHandlers(
  cfg: DragCreateConfig,
): Required<Pick<EditorTool, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onDeactivate'>> {
  let start: Point | null = null;
  let startScreen: Point | null = null;
  let dragged = false;
  let last: ToolPointerEvent | null = null;

  const args = (e: ToolPointerEvent): BuildArgs => {
    const s = start!;
    let end = e.point;
    if (cfg.mode === 'line' && e.shiftKey) end = constrainAngle(s, end);
    const rect =
      cfg.mode === 'rect'
        ? constrainRect(s, end, { square: e.shiftKey, fromCenter: e.altKey })
        : constrainRect(s, end, {});
    return { start: s, end, rect, dragged, artboard: activeArtboard(), e };
  };

  const preview = rafThrottle(() => {
    if (!start || !last) return;
    setCanvasUi({ draft: cfg.build(args(last)) });
  });

  const reset = () => {
    start = null;
    startScreen = null;
    dragged = false;
    last = null;
    preview.cancel();
    setCanvasUi({ draft: null });
  };

  return {
    onPointerDown(e: ToolPointerEvent) {
      if (e.button !== 0) return;
      start = e.point;
      startScreen = e.screen;
      dragged = false;
      last = e;
    },
    onPointerMove(e: ToolPointerEvent) {
      if (!start || !startScreen) return;
      if (!dragged && Math.hypot(e.screen.x - startScreen.x, e.screen.y - startScreen.y) < CLICK_PX) return;
      dragged = true;
      last = e;
      preview();
    },
    onPointerUp(e: ToolPointerEvent) {
      if (!start) return;
      last = e;
      const layer = cfg.build(args(e));
      reset();
      if (layer) commitLayer(layer, cfg.label(), cfg.stayActive);
    },
    onDeactivate(_ctx: ToolContext) {
      reset();
    },
  };
}
