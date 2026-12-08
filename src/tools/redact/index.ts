import { EyeOff } from 'lucide-react';
import { effectTool } from '../shared/shapes';

/** Redact (K): drag a region to cover it with a solid box. */
export const redactTool = effectTool({ id: 'redact', icon: EyeOff, shortcut: 'k' });
