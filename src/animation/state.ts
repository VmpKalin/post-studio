/** UI state of the animation module (not in the document, not in history). Light: imported at startup. */
import { create } from 'zustand';
import type { Id } from '@/core/types';

export interface SelectedKey {
  layerId: Id;
  /** Index in time order. */
  index: number;
}

export interface AnimUiState {
  /** Timeline panel expanded. Collapsed by default. */
  open: boolean;
  playing: boolean;
  /** Preview / play all artboards in sequence with a slide transition. */
  carousel: boolean;
  selectedKey: SelectedKey | null;
}

export const useAnimUi = create<AnimUiState>()(() => ({
  open: false,
  playing: false,
  carousel: false,
  selectedKey: null,
}));

export const animUi = () => useAnimUi.getState();
export const setAnimUi = (patch: Partial<AnimUiState>) => useAnimUi.setState(patch);
