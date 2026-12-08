/**
 * The ToolContext given to every tool. One instance; the CanvasView registers itself as the host.
 */
import { useEditor } from '@/core/store';
import type { Id, Point } from '@/core/types';
import type { ToolContext } from '@/plugins/registry';
import { canvasUi, hiddenIds } from './canvasStore';
import { hitTest } from './hitTest';

/** Screen px used as hit tolerance around thin shapes. */
export const HIT_TOLERANCE_PX = 6;

interface CanvasHost {
  setCursor(cursor: string): void;
  requestRender(): void;
}

let host: CanvasHost | null = null;

export function setCanvasHost(h: CanvasHost | null): void {
  host = h;
}

export function screenToArtboard(p: Point): Point {
  const v = useEditor.getState().viewport;
  return { x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom };
}

export function artboardToScreen(p: Point): Point {
  const v = useEditor.getState().viewport;
  return { x: p.x * v.zoom + v.panX, y: p.y * v.zoom + v.panY };
}

export const toolContext: ToolContext = {
  get: () => useEditor.getState(),
  hitTest(p: Point, opts?: { deep?: boolean; includeLocked?: boolean }): Id | null {
    const s = useEditor.getState();
    return hitTest(s.doc, s.activeArtboardId, p, {
      tolerance: HIT_TOLERANCE_PX / s.viewport.zoom,
      deep: opts?.deep,
      includeLocked: opts?.includeLocked,
      hidden: hiddenIds(),
      enteredGroupId: canvasUi().enteredGroupId,
    });
  },
  screenToArtboard,
  artboardToScreen,
  setCursor(cursor: string) {
    host?.setCursor(cursor);
  },
  requestRender() {
    host?.requestRender();
  },
};
