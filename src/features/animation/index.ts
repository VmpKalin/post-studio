/**
 * Timeline, animation presets, video and GIF export (Phase 5). Registers features, dialogs, menu items,
 * the bottom timeline panel and shortcuts. Only light objects are imported here: the timeline UI,
 * playback, presets, mediabunny and gifenc are loaded with dynamic import() on first use.
 */
import { lazy } from 'react';
import { Clapperboard, Film, PanelBottom } from 'lucide-react';
import { eventToKey, registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import { registerBottomPanel, registerDialog, registerFeature, registerMenuItem } from '@/plugins/registry';
import { openVideoExport, toggleTimeline, togglePlayback, VIDEO_EXPORT_DIALOG } from './actions';
import { TimelineDock } from './dock';

const LayerAnimationPanel = lazy(() => import('./LayerPanel'));
const ArtboardAnimationPanel = lazy(() => import('./ArtboardPanel'));

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
    return true;
  return (
    target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(target.type)
  );
}

let installed = false;

export function registerAnimation(): void {
  registerBottomPanel({ id: 'animation-timeline', Component: TimelineDock });
  registerDialog({ id: VIDEO_EXPORT_DIALOG, Component: lazy(() => import('./VideoExportDialog')) });

  registerMenuItem({
    id: 'animation-timeline',
    labelKey: 'animation.menu.timeline',
    icon: PanelBottom,
    keys: 'shift+t',
    section: 'motion',
    run: toggleTimeline,
  });
  registerMenuItem({
    id: 'animation-export',
    labelKey: 'animation.menu.export',
    icon: Film,
    keys: 'shift+mod+e',
    section: 'motion',
    run: openVideoExport,
  });

  registerShortcut({
    id: 'animation-timeline',
    keys: ['shift+t'],
    labelKey: 'animation.shortcuts.timeline',
    groupKey: 'shortcutGroups.view',
    run: () => {
      if (editor().ui.dialog) return false;
      toggleTimeline();
    },
  });
  registerShortcut({
    id: 'animation-play',
    keys: ['shift+space'],
    labelKey: 'animation.shortcuts.play',
    groupKey: 'shortcutGroups.view',
    run: () => {
      if (editor().ui.dialog) return false;
      togglePlayback();
    },
  });
  registerShortcut({
    id: 'animation-export',
    keys: ['shift+mod+e'],
    labelKey: 'animation.shortcuts.export',
    groupKey: 'shortcutGroups.file',
    run: () => {
      if (editor().ui.dialog && editor().ui.dialog !== VIDEO_EXPORT_DIALOG) return false;
      openVideoExport();
    },
  });

  // The canvas claims Space (hand tool) in a capture listener before the shortcut registry sees it.
  // This capture listener is installed first (at startup), so Shift+Space reaches playback.
  if (!installed && typeof window !== 'undefined') {
    installed = true;
    let swallowKeyUp = false;
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.defaultPrevented || e.isComposing || editor().ui.dialog || isTyping(e.target)) return;
        if (eventToKey(e) !== 'shift+space') return;
        e.preventDefault();
        e.stopPropagation();
        swallowKeyUp = true;
        if (!e.repeat) togglePlayback();
      },
      true,
    );
    // A focused button would otherwise "click" on Space keyup and toggle a second time.
    window.addEventListener(
      'keyup',
      (e) => {
        if (!swallowKeyUp || e.key !== ' ') return;
        swallowKeyUp = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  }

  registerFeature({
    id: 'animation-artboard',
    labelKey: 'animation.panel.artboardTitle',
    icon: Clapperboard,
    placement: 'artboard',
    Panel: ArtboardAnimationPanel,
  });
  for (const placement of ['image', 'text'] as const) {
    registerFeature({
      id: `animation-${placement}`,
      labelKey: 'animation.panel.layerTitle',
      icon: Clapperboard,
      placement,
      Panel: LayerAnimationPanel,
    });
  }
}
