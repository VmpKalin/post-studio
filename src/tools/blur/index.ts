import { Droplet } from 'lucide-react';
import { effectTool } from '../shared/shapes';

/** Blur region (B): drag a region to blur what is below it. */
export const blurTool = effectTool({ id: 'blur', icon: Droplet, shortcut: 'b' });
