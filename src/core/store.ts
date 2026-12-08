import type { Draft } from 'immer';
import { create } from 'zustand';
import { createDocument, getArtboard } from './doc';
import { History, makeCommand } from './history';
import type { Artboard, Id, Layer, PostDocument } from './types';

export type Theme = 'light' | 'dark';

export interface Viewport {
  /** Screen px per artboard px. */
  zoom: number;
  /** Screen offset of the artboard origin inside the canvas element, in CSS px. */
  panX: number;
  panY: number;
}

/** Built-in dialogs plus any id registered with registerDialog. */
export type DialogId = null | 'export' | 'projects' | 'shortcuts' | 'settings' | 'newArtboard' | (string & {});

export interface UiState {
  theme: Theme;
  dialog: DialogId;
  showSafeZones: boolean;
  showRulers: boolean;
  snapping: boolean;
  /** Free-form options of the active tool (e.g. stroke color for pen). Persisted per tool id. */
  toolOptions: Record<string, Record<string, unknown>>;
  /** Layer id currently being cropped / text-edited, if any. */
  editingLayerId: Id | null;
  toast: { id: number; kind: 'info' | 'error' | 'success'; text: string } | null;
  /** Animation preview: when set, the canvas draws the active artboard at this time (ms). Null = static edit view. */
  previewTime: number | null;
}

export interface EditorState {
  doc: PostDocument;
  history: History;
  /** Bumped on every history change so React can re-render undo/redo buttons. */
  historyVersion: number;
  selection: Id[];
  activeArtboardId: Id;
  activeToolId: string;
  viewport: Viewport;
  ui: UiState;
  /** Bumped when runtime caches (bitmaps, fonts, adjusted images) change, to trigger a re-render. */
  renderTick: number;
}

export interface EditorActions {
  /** Apply an undoable change. Returns false when nothing changed. */
  apply(label: string, recipe: (d: Draft<PostDocument>) => void, opts?: { mergeKey?: string }): boolean;
  /** Close the current continuous gesture so the next change is a new undo step. */
  seal(): void;
  undo(): void;
  redo(): void;
  /** Replace the whole document (open project). Resets selection; history optional. */
  load(doc: PostDocument, history?: History): void;
  select(ids: Id[]): void;
  setActiveArtboard(id: Id): void;
  setTool(id: string): void;
  setViewport(v: Partial<Viewport>): void;
  setUi(patch: Partial<UiState>): void;
  setToolOptions(toolId: string, patch: Record<string, unknown>): void;
  toast(text: string, kind?: 'info' | 'error' | 'success'): void;
  bumpRender(): void;
}

export type EditorStore = EditorState & EditorActions;

const initialDoc = createDocument();

function initialTheme(): Theme {
  try {
    const t = localStorage.getItem('ps.theme');
    if (t === 'light' || t === 'dark') return t;
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

let toastSeq = 0;

export const useEditor = create<EditorStore>()((set, get) => ({
  doc: initialDoc,
  history: new History(),
  historyVersion: 0,
  selection: [],
  activeArtboardId: initialDoc.artboards[0]!.id,
  activeToolId: 'select',
  viewport: { zoom: 0.5, panX: 0, panY: 0 },
  renderTick: 0,
  ui: {
    theme: initialTheme(),
    dialog: null,
    showSafeZones: true,
    showRulers: false,
    snapping: true,
    toolOptions: {},
    editingLayerId: null,
    toast: null,
    previewTime: null,
  },

  apply(label, recipe, opts) {
    const { doc, history } = get();
    const res = makeCommand(
      doc,
      label,
      (d) => {
        recipe(d);
        d.updatedAt = Date.now();
      },
      opts?.mergeKey,
    );
    if (!res) return false;
    history.push(res.command);
    const sel = get().selection.filter((id) => !!res.next.layers[id]);
    set({ doc: res.next, historyVersion: get().historyVersion + 1, selection: sel });
    return true;
  },

  seal() {
    get().history.seal();
  },

  undo() {
    const { doc, history } = get();
    if (!history.canUndo) return;
    const next = history.undo(doc);
    set({
      doc: next,
      historyVersion: get().historyVersion + 1,
      selection: get().selection.filter((id) => !!next.layers[id]),
    });
    ensureActiveArtboard();
  },

  redo() {
    const { doc, history } = get();
    if (!history.canRedo) return;
    const next = history.redo(doc);
    set({
      doc: next,
      historyVersion: get().historyVersion + 1,
      selection: get().selection.filter((id) => !!next.layers[id]),
    });
    ensureActiveArtboard();
  },

  load(doc, history) {
    set({
      doc,
      history: history ?? new History(),
      historyVersion: get().historyVersion + 1,
      selection: [],
      activeArtboardId: doc.artboards[0]!.id,
      ui: { ...get().ui, editingLayerId: null },
    });
  },

  select(ids) {
    set({ selection: ids });
  },

  setActiveArtboard(id) {
    if (get().activeArtboardId !== id) set({ activeArtboardId: id, selection: [] });
  },

  setTool(id) {
    set({ activeToolId: id, ui: { ...get().ui, editingLayerId: null } });
  },

  setViewport(v) {
    set({ viewport: { ...get().viewport, ...v } });
  },

  setUi(patch) {
    const ui = { ...get().ui, ...patch };
    if (patch.theme) {
      try {
        localStorage.setItem('ps.theme', patch.theme);
      } catch {
        /* ignore */
      }
    }
    set({ ui });
  },

  setToolOptions(toolId, patch) {
    const ui = get().ui;
    set({
      ui: { ...ui, toolOptions: { ...ui.toolOptions, [toolId]: { ...ui.toolOptions[toolId], ...patch } } },
    });
  },

  toast(text, kind = 'info') {
    set({ ui: { ...get().ui, toast: { id: ++toastSeq, kind, text } } });
  },

  bumpRender() {
    set({ renderTick: get().renderTick + 1 });
  },
}));

function ensureActiveArtboard() {
  const { doc, activeArtboardId } = useEditor.getState();
  if (!getArtboard(doc, activeArtboardId)) useEditor.setState({ activeArtboardId: doc.artboards[0]!.id });
}

/* ---------- Selectors and helpers usable outside React ---------- */

export const editor = () => useEditor.getState();

export function activeArtboard(s: EditorState = editor()): Artboard {
  return getArtboard(s.doc, s.activeArtboardId) ?? s.doc.artboards[0]!;
}

export function selectedLayers(s: EditorState = editor()): Layer[] {
  return s.selection.map((id) => s.doc.layers[id]).filter((l): l is Layer => !!l);
}

/** The single selected layer, or null when zero or several are selected. */
export function singleSelected(s: EditorState = editor()): Layer | null {
  return s.selection.length === 1 ? (s.doc.layers[s.selection[0]!] ?? null) : null;
}
