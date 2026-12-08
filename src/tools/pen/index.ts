import { PenLine } from 'lucide-react';
import { ANNOTATION_RED } from '../shared/options';
import { freehandTool } from '../shared/freehand';

/** Pen (P): freehand stroke, simplified with Ramer-Douglas-Peucker. Stays active after each stroke. */
export const penTool = freehandTool({
  id: 'pen',
  icon: PenLine,
  shortcut: 'p',
  defaults: { color: ANNOTATION_RED, width: 6 },
  blendMode: 'normal',
  maxWidth: 60,
});
