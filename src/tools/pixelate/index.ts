import { Grid3x3 } from 'lucide-react';
import { effectTool } from '../shared/shapes';

/** Pixelate region (X): drag a region to pixelate what is below it. */
export const pixelateTool = effectTool({ id: 'pixelate', icon: Grid3x3, shortcut: 'x' });
