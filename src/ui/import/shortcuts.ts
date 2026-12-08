/** Shortcuts owned by the import / persistence / export module. */
import { registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import { t } from '@/i18n';
import { canCopyImages, copyArtboardPng } from '@/export/clipboard';
import { flushSave, isPersistenceAvailable } from '@/persistence/session';
import { openFilePicker } from './importFlow';

/** Copy the active artboard as PNG (1x) with toasts. */
export function copyActiveArtboard(): void {
  const s = editor();
  if (!canCopyImages()) {
    s.toast(t('io.export.copyUnsupported'), 'error');
    return;
  }
  copyArtboardPng(s.doc, s.activeArtboardId).then(
    () => editor().toast(t('io.export.copied'), 'success'),
    (err: unknown) => {
      console.warn('[export] copy failed', err);
      editor().toast(t('io.export.copyFailed'), 'error');
    },
  );
}

let registered = false;

export function registerIoShortcuts(): void {
  if (registered) return;
  registered = true;
  registerShortcut({
    id: 'io.openFiles',
    keys: ['mod+o'],
    labelKey: 'io.shortcuts.openFiles',
    groupKey: 'shortcutGroups.file',
    run: () => openFilePicker(),
  });
  registerShortcut({
    id: 'io.projects',
    keys: ['mod+p'],
    labelKey: 'io.shortcuts.projects',
    groupKey: 'shortcutGroups.file',
    run: () => editor().setUi({ dialog: editor().ui.dialog === 'projects' ? null : 'projects' }),
  });
  registerShortcut({
    id: 'io.save',
    keys: ['mod+s'],
    labelKey: 'io.shortcuts.save',
    groupKey: 'shortcutGroups.file',
    allowInInputs: true,
    run: () => {
      if (!isPersistenceAvailable()) {
        editor().toast(t('io.errors.storageUnavailable'), 'error');
        return;
      }
      void flushSave().then(() => editor().toast(t('io.projects.saved'), 'success'));
    },
  });
  registerShortcut({
    id: 'io.copyPng',
    keys: ['shift+mod+c'],
    labelKey: 'io.shortcuts.copyPng',
    groupKey: 'shortcutGroups.file',
    run: () => copyActiveArtboard(),
  });
}
