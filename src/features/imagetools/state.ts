/** Runtime state of the image tools (not in history): running jobs per layer and the title suggestion. */
import { create } from 'zustand';
import type { Id, Rect } from '@/core/types';

export type JobKind = 'bg' | 'upscale';

export interface Job {
  kind: JobKind;
  phase: 'prepare' | 'download' | 'init' | 'process' | 'save';
  /** 0..1, null = indeterminate. */
  progress: number | null;
}

export interface TitleSuggestion {
  artboardId: Id;
  /** Image layer the search was limited to (image panel), or null for the whole artboard. */
  scopeLayerId: Id | null;
  /** Text layer that will be moved, or null when a new title is added. */
  targetLayerId: Id | null;
  /** Suggested box in artboard px. */
  rect: Rect;
  calmness: number;
  color: string;
  pill?: string;
  /** Small render of the artboard (object URL) for the preview. */
  previewUrl: string;
  previewWidth: number;
  previewHeight: number;
}

interface ImageToolsState {
  jobs: Record<Id, Job>;
  suggestion: TitleSuggestion | null;
  /** Key of the scope being analyzed for a title ("artboardId:layerId"). */
  suggesting: string | null;
}

export const useImageTools = create<ImageToolsState>(() => ({
  jobs: {},
  suggestion: null,
  suggesting: null,
}));

export function setJob(layerId: Id, job: Job | null): void {
  const jobs = { ...useImageTools.getState().jobs };
  if (job) jobs[layerId] = job;
  else delete jobs[layerId];
  useImageTools.setState({ jobs });
}

export function isBusy(layerId: Id): boolean {
  return !!useImageTools.getState().jobs[layerId];
}

export function setSuggestion(s: TitleSuggestion | null): void {
  const prev = useImageTools.getState().suggestion;
  if (prev && prev.previewUrl !== s?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
  useImageTools.setState({ suggestion: s });
}

export const scopeKey = (artboardId: Id, layerId: Id | null) => `${artboardId}:${layerId ?? ''}`;
