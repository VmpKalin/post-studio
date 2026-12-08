import { Minus } from 'lucide-react';
import { lineTool as makeLineTool } from '../shared/shapes';

/** Line (L): drag from start to end, shift snaps to 45 degrees. */
export const lineTool = makeLineTool({ id: 'line', icon: Minus, shortcut: 'l' });
