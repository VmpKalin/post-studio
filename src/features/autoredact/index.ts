/**
 * Auto-redact assistant, OCR and faces (Phase 3). Registers features, tools, dialogs, menu items and
 * shortcuts of this module. Only light objects live here: the flow (run.ts), panels, overlay, OCR
 * and face detection load on first use.
 */
import { createElement, lazy, Suspense, type ComponentType } from 'react';
import { ScanEye } from 'lucide-react';
import { registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import {
  registerFeature,
  registerMenuItem,
  registerTool,
  type EditorTool,
  type ToolContext,
} from '@/plugins/registry';
import { AUTOREDACT_TOOL_ID, toolImpl } from './bridge';

const KEYS = 'shift+k';
/** Approximate first-use download (OCR runtime + ukr/eng data ~6.2 MB, face runtime + model ~3.7 MB). */
const DOWNLOAD_BYTES = 6_221_000 + 3_715_000;

/** Wrap a lazy component so it never suspends its host (canvas overlay, options panel). */
function deferred<P extends object>(load: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  const Lazy = lazy(load);
  return function Deferred(props: P) {
    return createElement(Suspense, { fallback: null }, createElement(Lazy as ComponentType<P>, props));
  };
}

/** Start the assistant on the selected image layer, or the whole artboard when no image is selected. */
export function startAutoredact(): void {
  void import('./run').then((m) => m.startAssistant());
}

const autoredactTool: EditorTool = {
  id: AUTOREDACT_TOOL_ID,
  labelKey: 'autoredact.tool',
  icon: ScanEye,
  group: 'redact',
  cursor: 'default',
  hidden: true,
  onActivate: (ctx: ToolContext) => toolImpl.current?.onActivate?.(ctx),
  onDeactivate: (ctx) => toolImpl.current?.onDeactivate?.(ctx),
  onPointerDown: (e, ctx) => toolImpl.current?.onPointerDown?.(e, ctx),
  onPointerMove: (e, ctx) => toolImpl.current?.onPointerMove?.(e, ctx),
  onPointerUp: (e, ctx) => toolImpl.current?.onPointerUp?.(e, ctx),
  onKeyDown: (e, ctx) => {
    const impl = toolImpl.current?.onKeyDown;
    if (impl) return impl(e, ctx);
    if (e.key !== 'Escape') return false;
    editor().setTool('select');
    return true;
  },
  Overlay: deferred(() => import('./Overlay')),
  OptionsPanel: deferred(() => import('./Panel').then((m) => ({ default: m.ToolOptions }))),
};

export function registerAutoredact(): void {
  registerTool(autoredactTool);
  registerFeature({
    id: 'autoredact',
    labelKey: 'autoredact.title',
    icon: ScanEye,
    placement: 'image',
    downloadBytes: DOWNLOAD_BYTES,
    Panel: lazy(() => import('./Panel')),
  });
  registerMenuItem({
    id: 'autoredact',
    labelKey: 'autoredact.menu',
    icon: ScanEye,
    keys: KEYS,
    section: 'smart',
    run: startAutoredact,
  });
  registerShortcut({
    id: 'autoredact.start',
    keys: [KEYS],
    labelKey: 'autoredact.menu',
    groupKey: 'shortcutGroups.tools',
    run: () => {
      if (editor().ui.dialog) return false;
      startAutoredact();
    },
  });
}
