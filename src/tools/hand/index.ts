import { Hand } from 'lucide-react';
import type { EditorTool, ToolPointerEvent } from '@/plugins/registry';
import { panBy } from '@/editor/viewport';

let last: { x: number; y: number } | null = null;

/** Hand (H): drag to pan the view. */
export const handTool: EditorTool = {
  id: 'hand',
  labelKey: 'tools.hand',
  icon: Hand,
  shortcut: 'h',
  group: 'select',
  cursor: 'grab',
  onPointerDown(e: ToolPointerEvent, ctx) {
    last = e.screen;
    ctx.setCursor('grabbing');
  },
  onPointerMove(e: ToolPointerEvent) {
    if (!last) return;
    panBy(e.screen.x - last.x, e.screen.y - last.y);
    last = e.screen;
  },
  onPointerUp(_e, ctx) {
    last = null;
    ctx.setCursor('grab');
  },
  onDeactivate() {
    last = null;
  },
};
