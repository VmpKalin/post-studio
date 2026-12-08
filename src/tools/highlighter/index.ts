import { Highlighter } from 'lucide-react';
import { HIGHLIGHTER_YELLOW } from '../shared/options';
import { freehandTool } from '../shared/freehand';

/** Highlighter (M): wide translucent stroke with multiply blending. Stays active after each stroke. */
export const highlighterTool = freehandTool({
  id: 'highlighter',
  icon: Highlighter,
  shortcut: 'm',
  defaults: { color: HIGHLIGHTER_YELLOW, width: 28 },
  blendMode: 'multiply',
  swatches: [
    HIGHLIGHTER_YELLOW,
    'rgba(34,197,94,0.4)',
    'rgba(59,130,246,0.35)',
    'rgba(236,72,153,0.4)',
    'rgba(249,115,22,0.4)',
  ],
  maxWidth: 120,
});
