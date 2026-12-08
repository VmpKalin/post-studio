import { registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';

/** App level shortcuts. Modules register their own (tools, panels, export). */
export function registerCoreShortcuts(): void {
  registerShortcut({
    id: 'undo',
    keys: ['mod+z'],
    labelKey: 'app.undo',
    groupKey: 'shortcutGroups.general',
    run: () => editor().undo(),
  });
  registerShortcut({
    id: 'redo',
    keys: ['shift+mod+z', 'mod+y'],
    labelKey: 'app.redo',
    groupKey: 'shortcutGroups.general',
    run: () => editor().redo(),
  });
  registerShortcut({
    id: 'shortcuts',
    keys: ['?'],
    labelKey: 'app.shortcuts',
    groupKey: 'shortcutGroups.general',
    run: () => editor().setUi({ dialog: editor().ui.dialog === 'shortcuts' ? null : 'shortcuts' }),
  });
  registerShortcut({
    id: 'escape-dialog',
    keys: ['escape'],
    labelKey: 'shortcuts.closeDialog',
    groupKey: 'shortcutGroups.general',
    run: () => {
      if (!editor().ui.dialog) return false;
      editor().setUi({ dialog: null });
    },
  });
}
