import { Circle } from 'lucide-react';
import { boxShapeTool } from '../shared/shapes';

/** Ellipse (O): drag to draw, shift = circle, alt = from center. */
export const ellipseTool = boxShapeTool({ id: 'ellipse', icon: Circle, shortcut: 'o' });
