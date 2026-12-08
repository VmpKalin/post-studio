/**
 * Factories for the simple drawing tools (rect / ellipse / line / arrow) and region effect tools.
 */
import type { LucideIcon } from 'lucide-react';
import { createEffectLayer, createShapeLayer } from '@/core/doc';
import type { ArrowHead, EffectKind } from '@/core/types';
import type { EditorTool } from '@/plugins/registry';
import { t } from '@/i18n';
import { pointsToBox } from '@/editor/geometry';
import { dragCreateHandlers } from './dragCreate';
import {
  ANNOTATION_RED,
  fillOf,
  getToolOptions,
  strokeOf,
  type BoxShapeOptions,
  type StrokeOptions,
} from './options';
import { createOptionsPanel, type OptionField } from './OptionsPanel';

const STROKE_WIDTH: OptionField = {
  type: 'range',
  key: 'width',
  labelKey: 'editor.options.strokeWidth',
  min: 1,
  max: 60,
  unit: ' px',
};
const COLOR: OptionField = { type: 'color', key: 'color', labelKey: 'editor.options.color' };

/* ---------- Rect / ellipse ---------- */

export const BOX_SHAPE_DEFAULTS: BoxShapeOptions = {
  color: ANNOTATION_RED,
  width: 6,
  stroke: true,
  fill: false,
  fillColor: ANNOTATION_RED,
  radius: 0,
};

export function boxShapeTool(def: {
  id: 'rect' | 'ellipse';
  icon: LucideIcon;
  shortcut: string;
}): EditorTool {
  const fields: OptionField[] = [
    { type: 'toggle', key: 'stroke', labelKey: 'editor.options.stroke' },
    { ...COLOR, visibleIf: (o) => !!o.stroke },
    { ...STROKE_WIDTH, visibleIf: (o) => !!o.stroke },
    { type: 'toggle', key: 'fill', labelKey: 'editor.options.fill' },
    { type: 'color', key: 'fillColor', labelKey: 'editor.options.fillColor', visibleIf: (o) => !!o.fill },
  ];
  if (def.id === 'rect')
    fields.push({
      type: 'range',
      key: 'radius',
      labelKey: 'editor.options.cornerRadius',
      min: 0,
      max: 200,
      unit: ' px',
    });
  return {
    id: def.id,
    labelKey: `tools.${def.id}`,
    icon: def.icon,
    shortcut: def.shortcut,
    group: 'draw',
    cursor: 'crosshair',
    ...dragCreateHandlers({
      mode: 'rect',
      label: () => t(`editor.history.add.${def.id}`),
      build: ({ rect, dragged, artboard, start }) => {
        const o = getToolOptions(def.id, BOX_SHAPE_DEFAULTS);
        let r = rect;
        if (!dragged) {
          const s = Math.round(Math.min(artboard.width, artboard.height) * 0.25);
          r = { x: start.x - s / 2, y: start.y - s / 2, width: s, height: s };
        } else if (r.width < 2 || r.height < 2) return null;
        return createShapeLayer(artboard.id, def.id, r, {
          stroke: strokeOf(o, o.stroke || !o.fill),
          fill: fillOf(o),
          cornerRadius: def.id === 'rect' ? o.radius : 0,
        });
      },
    }),
    OptionsPanel: createOptionsPanel(def.id, BOX_SHAPE_DEFAULTS, fields),
  };
}

/* ---------- Line / arrow ---------- */

export interface LineOptions extends StrokeOptions {
  startHead: ArrowHead;
  endHead: ArrowHead;
}

const HEAD_CHOICES = [
  { value: 'none', labelKey: 'editor.options.headNone' },
  { value: 'triangle', labelKey: 'editor.options.headTriangle' },
  { value: 'open', labelKey: 'editor.options.headOpen' },
];

export function lineTool(def: { id: 'line' | 'arrow'; icon: LucideIcon; shortcut: string }): EditorTool {
  const defaults: LineOptions = {
    color: ANNOTATION_RED,
    width: 6,
    startHead: 'none',
    endHead: def.id === 'arrow' ? 'triangle' : 'none',
  };
  const fields: OptionField[] = [COLOR, STROKE_WIDTH];
  if (def.id === 'arrow') {
    fields.push(
      { type: 'choice', key: 'startHead', labelKey: 'editor.options.startHead', choices: HEAD_CHOICES },
      { type: 'choice', key: 'endHead', labelKey: 'editor.options.endHead', choices: HEAD_CHOICES },
    );
  }
  return {
    id: def.id,
    labelKey: `tools.${def.id}`,
    icon: def.icon,
    shortcut: def.shortcut,
    group: 'annotate',
    cursor: 'crosshair',
    ...dragCreateHandlers({
      mode: 'line',
      label: () => t(`editor.history.add.${def.id}`),
      build: ({ start, end, dragged, artboard }) => {
        if (!dragged || Math.hypot(end.x - start.x, end.y - start.y) < 2) return null;
        const o = getToolOptions(def.id, defaults);
        const { rect, points } = pointsToBox([start, end]);
        return createShapeLayer(artboard.id, def.id, rect, {
          points,
          stroke: strokeOf(o),
          arrowStart: def.id === 'arrow' ? o.startHead : 'none',
          arrowEnd: def.id === 'arrow' ? o.endHead : 'none',
        });
      },
    }),
    OptionsPanel: createOptionsPanel(def.id, defaults, fields),
  };
}

/* ---------- Blur / pixelate / redact regions ---------- */

export interface EffectOptions {
  amount: number;
  color: string;
  shape: 'rect' | 'ellipse';
}

export function effectTool(def: { id: EffectKind; icon: LucideIcon; shortcut: string }): EditorTool {
  const defaults: EffectOptions = {
    amount: def.id === 'blur' ? 16 : 14,
    color: '#111111',
    shape: 'rect',
  };
  const fields: OptionField[] = [
    {
      type: 'choice',
      key: 'shape',
      labelKey: 'editor.options.shape',
      choices: [
        { value: 'rect', labelKey: 'editor.options.shapeRect' },
        { value: 'ellipse', labelKey: 'editor.options.shapeEllipse' },
      ],
    },
  ];
  if (def.id === 'redact')
    fields.push({
      type: 'color',
      key: 'color',
      labelKey: 'editor.options.color',
      swatches: ['#111111', '#ffffff', '#ef4444', '#3b82f6'],
    });
  else
    fields.push({
      type: 'range',
      key: 'amount',
      labelKey: def.id === 'blur' ? 'editor.options.blurAmount' : 'editor.options.blockSize',
      min: 2,
      max: def.id === 'blur' ? 80 : 60,
      unit: ' px',
    });
  return {
    id: def.id,
    labelKey: `tools.${def.id}`,
    icon: def.icon,
    shortcut: def.shortcut,
    group: 'redact',
    cursor: 'crosshair',
    ...dragCreateHandlers({
      mode: 'rect',
      label: () => t(`editor.history.add.${def.id}`),
      build: ({ rect, dragged, artboard }) => {
        if (!dragged || rect.width < 2 || rect.height < 2) return null;
        const o = getToolOptions(def.id, defaults);
        const l = createEffectLayer(artboard.id, def.id, rect);
        l.shape = o.shape;
        if (def.id === 'redact') l.color = o.color;
        else l.amount = o.amount;
        return l;
      },
    }),
    OptionsPanel: createOptionsPanel(def.id, defaults, fields),
  };
}
