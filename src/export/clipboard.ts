/**
 * Copy an artboard to the clipboard as PNG. The heavy export module is loaded lazily inside the
 * ClipboardItem promise, so the user activation of the click / shortcut is preserved (Safari).
 */
import type { Id, PostDocument } from '@/core/types';

export function canCopyImages(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  );
}

export class ClipboardUnsupportedError extends Error {
  constructor() {
    super('Clipboard images are not supported');
    this.name = 'ClipboardUnsupportedError';
  }
}

export async function copyArtboardPng(doc: PostDocument, artboardId: Id, scale = 1): Promise<void> {
  if (!canCopyImages()) throw new ClipboardUnsupportedError();
  const blob = import('./export').then((m) =>
    m.exportArtboard(doc, artboardId, { format: 'png', quality: 1, scale }),
  );
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}
