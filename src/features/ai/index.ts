/**
 * AI text and vision with the user's own key (Phase 4). Registers features, dialogs, menu items and shortcuts.
 * Light on purpose: the SDK, web-llm, prompts and every panel load with dynamic import() on first use.
 */
import { createElement, lazy } from 'react';
import { Accessibility, KeyRound, MessageSquareText, Scissors, WandSparkles } from 'lucide-react';
import { registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import {
  registerBottomPanel,
  registerDialog,
  registerFeature,
  registerMenuItem,
  type SmartFeature,
} from '@/plugins/registry';
import { useSendPreview } from './sendPreview';

const SettingsDialog = lazy(() => import('./SettingsDialog'));
const CaptionDialog = lazy(() => import('./CaptionDialog'));
const AltTextDialog = lazy(() => import('./AltText').then((m) => ({ default: m.AltTextDialog })));
const AltTextPanel = lazy(() => import('./AltText').then((m) => ({ default: m.AltTextPanel })));
const TitleFitPanel = lazy(() => import('./TitleFitPanel'));
const SendPreviewHost = lazy(() => import('./SendPreviewHost'));

export const AI_DIALOGS = {
  settings: 'ai-settings',
  caption: 'ai-caption',
  altText: 'ai-alt-text',
} as const;

/** Mounted always (bottom panel slot); loads the preview UI only when something is pending. */
function SendPreviewSlot() {
  const active = useSendPreview((s) => !!s.pending || !!s.background);
  return active ? createElement(SendPreviewHost) : null;
}

function toggleDialog(id: string): void {
  const s = editor();
  s.setUi({ dialog: s.ui.dialog === id ? null : id });
}

function makePost(): void {
  void import('./makePost').then((m) => m.makePost());
}

export const titleFitFeature: SmartFeature = {
  id: 'ai-titlefit',
  labelKey: 'ai.fit.title',
  icon: Scissors,
  placement: 'text',
  Panel: TitleFitPanel,
};

export const altTextFeature: SmartFeature = {
  id: 'ai-alttext',
  labelKey: 'ai.alt.title',
  icon: Accessibility,
  placement: 'artboard',
  Panel: AltTextPanel,
};

let registered = false;

export function registerAi(): void {
  if (registered) return;
  registered = true;

  registerDialog({ id: AI_DIALOGS.settings, Component: SettingsDialog });
  registerDialog({ id: AI_DIALOGS.caption, Component: CaptionDialog });
  registerDialog({ id: AI_DIALOGS.altText, Component: AltTextDialog });
  registerBottomPanel({ id: 'ai-send-preview', Component: SendPreviewSlot });
  registerFeature(titleFitFeature);
  registerFeature(altTextFeature);

  registerMenuItem({
    id: 'ai-caption',
    labelKey: 'ai.menu.caption',
    icon: MessageSquareText,
    keys: 'mod+j',
    section: 'ai',
    run: () => editor().setUi({ dialog: AI_DIALOGS.caption }),
  });
  registerMenuItem({
    id: 'ai-make-post',
    labelKey: 'ai.menu.makePost',
    icon: WandSparkles,
    keys: 'shift+mod+j',
    section: 'ai',
    run: makePost,
  });
  registerMenuItem({
    id: 'ai-alt-text',
    labelKey: 'ai.menu.altText',
    icon: Accessibility,
    section: 'ai',
    run: () => editor().setUi({ dialog: AI_DIALOGS.altText }),
  });
  registerMenuItem({
    id: 'ai-settings',
    labelKey: 'ai.menu.settings',
    icon: KeyRound,
    keys: 'mod+,',
    section: 'ai',
    run: () => editor().setUi({ dialog: AI_DIALOGS.settings }),
  });

  registerShortcut({
    id: 'ai.caption',
    keys: ['mod+j'],
    labelKey: 'ai.menu.caption',
    groupKey: 'ai.shortcutGroup',
    run: () => toggleDialog(AI_DIALOGS.caption),
  });
  registerShortcut({
    id: 'ai.makePost',
    keys: ['shift+mod+j'],
    labelKey: 'ai.menu.makePost',
    groupKey: 'ai.shortcutGroup',
    run: makePost,
  });
  registerShortcut({
    id: 'ai.settings',
    // The comma key reports "б" on the Ukrainian layout (eventToKey maps only letters and digits physically).
    keys: ['mod+,', 'mod+б'],
    labelKey: 'ai.menu.settings',
    groupKey: 'ai.shortcutGroup',
    run: () => toggleDialog(AI_DIALOGS.settings),
  });
}
