/**
 * Freehand drawing (pen, highlighter). Collects coalesced pointer samples, previews the stroke as a draft,
 * simplifies with Ramer-Douglas-Peucker on pointer up. Shift draws a straight segment from the start.
 */
import type { LucideIcon } from 'lucide-react';
import { createShapeLayer } from '@/core/doc';
import { activeArtboard, useEditor } from '@/core/store';
import type { BlendMode, Point, ShapeLayer } from '@/core/types';
import type { EditorTool, ToolContext, ToolPointerEvent } from '@/plugins/registry';
import { t } from '@/i18n';
import { setCanvasUi } from '@/editor/canvasStore';
import { constrainAngle, pointsToBox } from '@/editor/geometry';
import { rafThrottle } from '@/editor/raf';
import { dedupePoints, simplifyPoints } from '@/editor/simplify';
import { commitLayer } from './dragCreate';
import { getToolOptions, type StrokeOptions } from './options';
import { createOptionsPanel, type OptionField } from './OptionsPanel';

export interface FreehandDef {
  id: 'pen' | 'highlighter';
  icon: LucideIcon;
  shortcut: string;
  defaults: StrokeOptions;
  blendMode: BlendMode;
  swatches?: string[];
  maxWidth: number;
}

export function freehandTool(def: FreehandDef): EditorTool {
  let pts: Point[] = [];
  let drawing = false;
  let straight = false;
  let ctxRef: ToolContext | null = null;

  const build = (raw: Point[], zoom: number, simplify: boolean): ShapeLayer | null => {
    const ab = activeArtboard();
    let p = straight && raw.length > 1 ? [raw[0]!, raw[raw.length - 1]!] : dedupePoints(raw, 0.75 / zoom);
    if (simplify && p.length > 2) p = simplifyPoints(p, 0.9 / zoom);
    if (p.length < 2) return null;
    const o = getToolOptions(def.id, def.defaults);
    const { rect, points } = pointsToBox(p);
    return createShapeLayer(ab.id, def.id === 'pen' ? 'path' : 'highlighter', rect, {
      points,
      stroke: { enabled: true, color: o.color, width: o.width },
      blendMode: def.blendMode,
    });
  };

  const preview = rafThrottle(() => {
    if (!drawing) return;
    setCanvasUi({ draft: build(pts, useEditor.getState().viewport.zoom, false) });
  });

  const addSamples = (e: ToolPointerEvent) => {
    if (straight) {
      const start = pts[0]!;
      pts = [start, e.shiftKey ? constrainAngle(start, e.point) : e.point];
      return;
    }
    const ce = e.native.getCoalescedEvents?.() ?? [];
    if (ce.length > 1 && ctxRef) {
      const ox = e.screen.x - e.native.clientX;
      const oy = e.screen.y - e.native.clientY;
      for (const c of ce) pts.push(ctxRef.screenToArtboard({ x: c.clientX + ox, y: c.clientY + oy }));
    } else pts.push(e.point);
  };

  const reset = () => {
    drawing = false;
    pts = [];
    straight = false;
    preview.cancel();
    setCanvasUi({ draft: null });
  };

  const fields: OptionField[] = [
    { type: 'color', key: 'color', labelKey: 'editor.options.color', swatches: def.swatches },
    {
      type: 'range',
      key: 'width',
      labelKey: 'editor.options.strokeWidth',
      min: 1,
      max: def.maxWidth,
      unit: ' px',
    },
  ];

  return {
    id: def.id,
    labelKey: `tools.${def.id}`,
    icon: def.icon,
    shortcut: def.shortcut,
    group: 'annotate',
    cursor: 'crosshair',
    onPointerDown(e, ctx) {
      if (e.button !== 0) return;
      ctxRef = ctx;
      drawing = true;
      straight = e.shiftKey;
      pts = [e.point];
    },
    onPointerMove(e, ctx) {
      if (!drawing) return;
      ctxRef = ctx;
      if (e.shiftKey && !straight && pts.length) {
        straight = true;
      }
      addSamples(e);
      preview();
    },
    onPointerUp(e) {
      if (!drawing) return;
      addSamples(e);
      const layer = build(pts, useEditor.getState().viewport.zoom, true);
      reset();
      if (layer) commitLayer(layer, t(`editor.history.add.${def.id}`), true);
    },
    onDeactivate() {
      reset();
    },
    OptionsPanel: createOptionsPanel(def.id, def.defaults, fields),
  };
}
