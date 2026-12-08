import { MoveUpRight } from 'lucide-react';
import { lineTool } from '../shared/shapes';

/** Arrow (A): drag from tail to head, shift snaps to 45 degrees. */
export const arrowTool = lineTool({ id: 'arrow', icon: MoveUpRight, shortcut: 'a' });
