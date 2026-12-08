import { useEditor } from '@/core/store';
import type { Fill, Stroke } from '@/core/types';

/** Tool defaults merged with what the user picked (store.ui.toolOptions[toolId]). */
export function getToolOptions<T extends object>(toolId: string, defaults: T): T {
  const saved = useEditor.getState().ui.toolOptions[toolId] as Partial<T> | undefined;
  return { ...defaults, ...saved };
}

export function setToolOption(toolId: string, patch: Record<string, unknown>): void {
  useEditor.getState().setToolOptions(toolId, patch);
}

export const ANNOTATION_RED = '#ef4444';
export const HIGHLIGHTER_YELLOW = 'rgba(255,214,0,0.45)';

export interface StrokeOptions {
  color: string;
  width: number;
}

export interface BoxShapeOptions extends StrokeOptions {
  stroke: boolean;
  fill: boolean;
  fillColor: string;
  radius: number;
}

export function strokeOf(o: StrokeOptions, enabled = true): Stroke {
  return { enabled, color: o.color, width: o.width };
}

export function fillOf(o: { fill: boolean; fillColor: string }): Fill {
  return o.fill ? { type: 'solid', color: o.fillColor } : { type: 'none' };
}
