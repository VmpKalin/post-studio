import { CircleDot } from 'lucide-react';
import { createShapeLayer } from '@/core/doc';
import { activeArtboard, useEditor } from '@/core/store';
import type { Id, PostDocument } from '@/core/types';
import type { EditorTool } from '@/plugins/registry';
import { t } from '@/i18n';
import { commitLayer } from '../shared/dragCreate';
import { ANNOTATION_RED, getToolOptions } from '../shared/options';
import { createOptionsPanel } from '../shared/OptionsPanel';

export interface BadgeOptions {
  color: string;
  textColor: string;
  size: number;
}

const DEFAULTS: BadgeOptions = { color: ANNOTATION_RED, textColor: '#ffffff', size: 72 };

/** Next badge number on an artboard: max existing badge number + 1. */
export function nextBadgeNumber(doc: PostDocument, artboardId: Id): number {
  let max = 0;
  for (const l of Object.values(doc.layers)) {
    if (l.artboardId === artboardId && l.type === 'shape' && l.kind === 'badge')
      max = Math.max(max, l.badgeNumber);
  }
  return max + 1;
}

/** Numbered badge (N): click places a numbered circle; numbers auto-increment. Stays active. */
export const badgeTool: EditorTool = {
  id: 'badge',
  labelKey: 'tools.badge',
  icon: CircleDot,
  shortcut: 'n',
  group: 'annotate',
  cursor: 'crosshair',
  onPointerDown(e) {
    if (e.button !== 0) return;
    const s = useEditor.getState();
    const ab = activeArtboard(s);
    const o = getToolOptions('badge', DEFAULTS);
    const size = o.size;
    const n = nextBadgeNumber(s.doc, ab.id);
    const layer = createShapeLayer(
      ab.id,
      'badge',
      { x: e.point.x - size / 2, y: e.point.y - size / 2, width: size, height: size },
      {
        fill: { type: 'solid', color: o.color },
        stroke: { enabled: false, color: '#ffffff', width: 4 },
        badgeNumber: n,
        badgeTextColor: o.textColor,
        name: `${t('tools.badge')} ${n}`,
      },
    );
    commitLayer(layer, t('editor.history.add.badge'), true);
  },
  OptionsPanel: createOptionsPanel('badge', DEFAULTS, [
    { type: 'color', key: 'color', labelKey: 'editor.options.color' },
    {
      type: 'color',
      key: 'textColor',
      labelKey: 'editor.options.textColor',
      swatches: ['#ffffff', '#111111', '#facc15'],
    },
    { type: 'range', key: 'size', labelKey: 'editor.options.size', min: 24, max: 240, unit: ' px' },
  ]),
};
