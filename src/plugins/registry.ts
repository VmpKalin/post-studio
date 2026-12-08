/**
 * Plugin registry. The core never imports a specific tool, feature, layout generator or template.
 * Built-ins register themselves from src/tools/index.ts, src/features/index.ts, etc.
 */
import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { EditorStore } from '@/core/store';
import type { Id, Point, PostDocument, Rect } from '@/core/types';

/* ---------- Canvas tools ---------- */

export interface ToolPointerEvent {
  /** Point in artboard pixels. */
  point: Point;
  /** Point in CSS px relative to the canvas element. */
  screen: Point;
  button: number;
  shiftKey: boolean;
  altKey: boolean;
  /** Cmd on macOS, Ctrl elsewhere. */
  modKey: boolean;
  pressure: number;
  pointerType: string;
  native: PointerEvent;
}

export interface ToolContext {
  get(): EditorStore;
  /** Topmost visible, unlocked layer under an artboard point (top-level ancestor unless deep = true). */
  hitTest(p: Point, opts?: { deep?: boolean; includeLocked?: boolean }): Id | null;
  screenToArtboard(p: Point): Point;
  artboardToScreen(p: Point): Point;
  setCursor(cursor: string): void;
  /** Ask the canvas to redraw (store changes redraw automatically). */
  requestRender(): void;
}

export interface EditorTool {
  id: string;
  /** i18n key for the tool name. */
  labelKey: string;
  icon: LucideIcon;
  /** Single key, e.g. "v". Shown in the toolbar tooltip and the cheat sheet. */
  shortcut?: string;
  /** Toolbar group, used for separators. */
  group: 'select' | 'draw' | 'annotate' | 'redact' | 'insert';
  cursor?: string;
  onActivate?(ctx: ToolContext): void;
  onDeactivate?(ctx: ToolContext): void;
  onPointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  onDoubleClick?(e: ToolPointerEvent, ctx: ToolContext): void;
  /** Return true when the key was handled. */
  onKeyDown?(e: KeyboardEvent, ctx: ToolContext): boolean;
  /** SVG overlay drawn in artboard coordinates (inside a <g> already transformed by the viewport). */
  Overlay?: ComponentType<{ ctx: ToolContext; zoom: number }>;
  /** Options shown in the properties panel when nothing is selected and this tool is active. */
  OptionsPanel?: ComponentType;
  /** Not shown in the tool rail (modal helper tools activated by a feature, e.g. the redaction assistant). */
  hidden?: boolean;
}

/* ---------- Smart features (one-shot actions, panels) ---------- */

export interface FeatureContext {
  get(): EditorStore;
}

export interface SmartFeature {
  id: string;
  labelKey: string;
  icon?: LucideIcon;
  /**
   * Where the feature shows up: 'artboard' = properties sidebar when nothing is selected;
   * 'image' / 'text' = properties sidebar when exactly one layer of that type is selected;
   * 'global' = no panel (use registerMenuItem / registerDialog / shortcuts).
   */
  placement: 'artboard' | 'image' | 'text' | 'global';
  /** Approx. download size in bytes of lazy models, shown before first use. */
  downloadBytes?: number;
  isAvailable?(ctx: FeatureContext): boolean;
  /** Panel rendered in the properties sidebar. Lazy components are fine. */
  Panel?: ComponentType;
  run?(ctx: FeatureContext): Promise<void> | void;
}

/* ---------- Collage layout generators (Phase 2) ---------- */

export interface PhotoInfo {
  assetId: Id;
  width: number;
  height: number;
  /** Optional important region (normalized) from smart crop. */
  focus?: Rect;
}

export interface LayoutCell {
  /** Index into the input photos. */
  photo: number;
  rect: Rect;
  rotation?: number;
}

export interface LayoutCandidate {
  generatorId: string;
  cells: LayoutCell[];
  /** Filled by the scorer. */
  score?: number;
}

export interface LayoutInput {
  photos: PhotoInfo[];
  width: number;
  height: number;
  gap: number;
  padding: number;
  /** Preferred hero photo index, if any. */
  hero?: number;
  seed: number;
}

export interface LayoutGenerator {
  id: string;
  labelKey: string;
  minPhotos: number;
  maxPhotos: number;
  generate(input: LayoutInput): LayoutCandidate[];
}

/* ---------- Templates (Phase 6) ---------- */

export interface TemplateDef {
  id: string;
  labelKey: string;
  build(input: { doc: PostDocument; artboardId: Id }): void;
}

/* ---------- UI extension points ---------- */

/** A modal dialog opened with `useEditor.getState().setUi({ dialog: id })`. Render it with the shared Modal. */
export interface DialogDef {
  id: string;
  Component: ComponentType;
}

/** An entry in the top bar "more" menu. */
export interface MenuItemDef {
  id: string;
  labelKey: string;
  icon?: LucideIcon;
  /** Shortcut shown next to the label (the shortcut itself is registered with registerShortcut). */
  keys?: string;
  /** Menu section; items are grouped by section in registration order. */
  section: 'smart' | 'ai' | 'create' | 'motion';
  run(): void;
}

/** A panel docked above the artboard strip (e.g. the animation timeline). Return null to hide. */
export interface BottomPanelDef {
  id: string;
  Component: ComponentType;
}

/** Runs on every new document (first launch and "new project"): brand kit defaults and the like. */
export type DocInitializer = (doc: PostDocument) => PostDocument;

/* ---------- Registry ---------- */

const tools = new Map<string, EditorTool>();
const features = new Map<string, SmartFeature>();
const layouts = new Map<string, LayoutGenerator>();
const templates = new Map<string, TemplateDef>();
const dialogs = new Map<string, DialogDef>();
const menuItems = new Map<string, MenuItemDef>();
const bottomPanels = new Map<string, BottomPanelDef>();
const docInitializers: DocInitializer[] = [];

export function registerTool(t: EditorTool): void {
  tools.set(t.id, t);
}
export function registerFeature(f: SmartFeature): void {
  features.set(f.id, f);
}
export function registerLayoutGenerator(g: LayoutGenerator): void {
  layouts.set(g.id, g);
}
export function registerTemplate(t: TemplateDef): void {
  templates.set(t.id, t);
}

export const getTool = (id: string) => tools.get(id);
export const listTools = () => [...tools.values()];
export const getFeature = (id: string) => features.get(id);
export const listFeatures = () => [...features.values()];
export const listLayoutGenerators = () => [...layouts.values()];
export const getLayoutGenerator = (id: string) => layouts.get(id);
export const listTemplates = () => [...templates.values()];

export function registerDialog(d: DialogDef): void {
  dialogs.set(d.id, d);
}
export function registerMenuItem(m: MenuItemDef): void {
  menuItems.set(m.id, m);
}
export function registerBottomPanel(p: BottomPanelDef): void {
  bottomPanels.set(p.id, p);
}
export function registerDocInitializer(fn: DocInitializer): void {
  docInitializers.push(fn);
}
export const getDialog = (id: string) => dialogs.get(id);
export const listMenuItems = () => [...menuItems.values()];
export const listBottomPanels = () => [...bottomPanels.values()];
/** Apply all registered initializers to a fresh document. */
export function initializeDocument(doc: PostDocument): PostDocument {
  return docInitializers.reduce((d, fn) => fn(d), doc);
}
