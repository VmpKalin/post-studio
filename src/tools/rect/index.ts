import { Square } from 'lucide-react';
import { boxShapeTool } from '../shared/shapes';

/** Rectangle (R): drag to draw, shift = square, alt = from center. */
export const rectTool = boxShapeTool({ id: 'rect', icon: Square, shortcut: 'r' });
