/**
 * Transient canvas UI state (not part of the document, not in history): hover, marquee, snap guides,
 * the layer being drawn, text editing, entered group. Tools write here; overlays read it.
 */
import { create } from 'zustand';
import type { Id, Layer, Rect, TextLayer, Transform } from '@/core/types';
import type { Guide } from './snapping';

export interface TextEditState {
  /** Working copy. For new layers this is not in the document yet. */
  layer: TextLayer;
  isNew: boolean;
  /** Switch to the select tool after committing. */
  thenSelect: boolean;
}

export interface CanvasUiState {
  /** Canvas element size in CSS px. */
  size: { width: number; height: number };
  hoverId: Id | null;
  marquee: Rect | null;
  guides: Guide[];
  /** Layer being drawn by a creation tool; rendered on top of the artboard. */
  draft: Layer | null;
  /** Layers temporarily not drawn on the canvas (crop in progress). */
  hidden: Id[];
  textEdit: TextEditState | null;
  /** Group entered by double click: clicks select its children. */
  enteredGroupId: Id | null;
  /** Override of the selection frame during a multi-layer rotation. */
  gestureFrame: Transform | null;
  /** A transform gesture is running (handles are hidden). */
  gesture: 'move' | 'resize' | 'rotate' | 'marquee' | null;
  spaceDown: boolean;
  panning: boolean;
}

export const useCanvasUi = create<CanvasUiState>()(() => ({
  size: { width: 0, height: 0 },
  hoverId: null,
  marquee: null,
  guides: [],
  draft: null,
  hidden: [],
  textEdit: null,
  enteredGroupId: null,
  gestureFrame: null,
  gesture: null,
  spaceDown: false,
  panning: false,
}));

export const canvasUi = () => useCanvasUi.getState();

export function setCanvasUi(patch: Partial<CanvasUiState>): void {
  useCanvasUi.setState(patch);
}

const NO_GUIDES: Guide[] = [];

export function clearGuides(): void {
  if (useCanvasUi.getState().guides.length) useCanvasUi.setState({ guides: NO_GUIDES });
}

/** All ids hidden from the canvas render right now. */
export function hiddenIds(): Set<Id> {
  const s = useCanvasUi.getState();
  const out = new Set<Id>(s.hidden);
  if (s.textEdit && !s.textEdit.isNew) out.add(s.textEdit.layer.id);
  return out;
}
