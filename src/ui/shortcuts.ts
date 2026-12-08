/** Shortcuts owned by the UI module. Registration is idempotent (registry is a Map keyed by id). */
import { listShortcuts, registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import { listTools } from '@/plugins/registry';
import { addArtboardSameFormat, switchArtboard } from './commands';

let done = false;

export function registerUiShortcuts(): void {
  if (done) return;
  done = true;
  registerShortcut({
    id: 'ui.export',
    keys: ['mod+e'],
    labelKey: 'app.export',
    groupKey: 'shortcutGroups.file',
    allowInInputs: true,
    run: () => editor().setUi({ dialog: editor().ui.dialog === 'export' ? null : 'export' }),
  });
  registerShortcut({
    id: 'ui.newArtboard',
    keys: ['shift+mod+n'],
    labelKey: 'ui.strip.add',
    groupKey: 'shortcutGroups.file',
    run: () => addArtboardSameFormat(),
  });
  registerShortcut({
    id: 'ui.prevArtboard',
    keys: ['pageup'],
    labelKey: 'ui.strip.prev',
    groupKey: 'shortcutGroups.view',
    run: () => switchArtboard(-1),
  });
  registerShortcut({
    id: 'ui.nextArtboard',
    keys: ['pagedown'],
    labelKey: 'ui.strip.next',
    groupKey: 'shortcutGroups.view',
    run: () => switchArtboard(1),
  });
}

/**
 * One shortcut per registered tool (tool.shortcut -> setTool). Call after tools are registered.
 * Skips tools whose shortcut the tools module already registered (same id).
 */
export function registerToolShortcuts(): void {
  const existing = new Set(listShortcuts().map((s) => s.id));
  for (const tool of listTools()) {
    if (!tool.shortcut || existing.has(`tool.${tool.id}`)) continue;
    registerShortcut({
      id: `tool.${tool.id}`,
      keys: [tool.shortcut.toLowerCase()],
      labelKey: tool.labelKey,
      groupKey: 'shortcutGroups.tools',
      run: () => {
        if (editor().ui.dialog) return false;
        editor().setTool(tool.id);
      },
    });
  }
}
