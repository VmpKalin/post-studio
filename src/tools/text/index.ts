import { Type } from 'lucide-react';
import { createTextLayer } from '@/core/doc';
import { activeArtboard } from '@/core/store';
import type { Point, TextAlign } from '@/core/types';
import type { EditorTool, ToolPointerEvent } from '@/plugins/registry';
import { setCanvasUi } from '@/editor/canvasStore';
import { rectFromPoints } from '@/editor/geometry';
import { beginNewText, beginTextEdit, commitTextEdit } from '@/editor/textEdit';
import { getToolOptions } from '../shared/options';
import { createOptionsPanel } from '../shared/OptionsPanel';

export interface TextToolOptions {
  color: string;
  fontSize: number;
  align: TextAlign;
}

const DEFAULTS: TextToolOptions = { color: '#111111', fontSize: 64, align: 'left' };

let start: Point | null = null;
let startScreen: Point | null = null;
let dragged = false;

/** Text (T): click to type, drag to set the box width, click an existing text to edit it. */
export const textTool: EditorTool = {
  id: 'text',
  labelKey: 'tools.text',
  icon: Type,
  shortcut: 't',
  group: 'insert',
  cursor: 'text',
  onPointerDown(e: ToolPointerEvent, ctx) {
    if (e.button !== 0) return;
    const hit = ctx.hitTest(e.point, { deep: true });
    if (hit && ctx.get().doc.layers[hit]?.type === 'text') {
      beginTextEdit(hit);
      start = null;
      return;
    }
    commitTextEdit();
    start = e.point;
    startScreen = e.screen;
    dragged = false;
  },
  onPointerMove(e) {
    if (!start || !startScreen) return;
    if (!dragged && Math.hypot(e.screen.x - startScreen.x, e.screen.y - startScreen.y) < 4) return;
    dragged = true;
    const r = rectFromPoints(start, e.point);
    setCanvasUi({ marquee: r });
  },
  onPointerUp(e) {
    if (!start) return;
    const ab = activeArtboard();
    const o = getToolOptions('text', DEFAULTS);
    const lineH = Math.ceil(o.fontSize * 1.2);
    let x: number;
    let y: number;
    let w: number;
    if (dragged) {
      const r = rectFromPoints(start, e.point);
      x = r.x;
      y = r.y;
      w = Math.max(r.width, o.fontSize);
    } else {
      w = Math.round(ab.width * 0.6);
      x = Math.max(0, Math.min(start.x, ab.width - w));
      y = start.y - lineH / 2;
    }
    start = null;
    startScreen = null;
    setCanvasUi({ marquee: null });
    const layer = createTextLayer(ab.id, { x, y, width: w, height: lineH }, '', {
      color: o.color,
      fontSize: o.fontSize,
      align: o.align,
    });
    beginNewText(layer, true);
  },
  onDoubleClick(e, ctx) {
    const hit = ctx.hitTest(e.point, { deep: true });
    if (hit && ctx.get().doc.layers[hit]?.type === 'text') beginTextEdit(hit);
  },
  onDeactivate() {
    start = null;
    setCanvasUi({ marquee: null });
  },
  OptionsPanel: createOptionsPanel('text', DEFAULTS, [
    { type: 'color', key: 'color', labelKey: 'editor.options.color' },
    { type: 'range', key: 'fontSize', labelKey: 'editor.options.fontSize', min: 12, max: 300, unit: ' px' },
    {
      type: 'choice',
      key: 'align',
      labelKey: 'editor.options.align',
      choices: [
        { value: 'left', labelKey: 'editor.options.alignLeft' },
        { value: 'center', labelKey: 'editor.options.alignCenter' },
        { value: 'right', labelKey: 'editor.options.alignRight' },
      ],
    },
  ]),
};
