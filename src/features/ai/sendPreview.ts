/**
 * Send preview gate. Every request to a provider first shows exactly what will be sent (images at the size
 * sent, full system and user prompt, destination) and waits for Send or Cancel. Light module: the UI that
 * renders it is lazy.
 */
import { create } from 'zustand';
import type { AiRequest } from '@/ai/types';

export interface PendingSend {
  request: AiRequest;
  destination: string;
  resolve(ok: boolean): void;
}

/** A request started from a menu or shortcut (no panel of its own): shown as a small bar with Cancel. */
export interface BackgroundTask {
  label: string;
  cancel(): void;
}

export const useSendPreview = create<{ pending: PendingSend | null; background: BackgroundTask | null }>(
  () => ({
    pending: null,
    background: null,
  }),
);

/** Show a "working" bar with a Cancel button until the returned function is called. */
export function showBackgroundTask(task: BackgroundTask): () => void {
  useSendPreview.setState({ background: task });
  return () => {
    if (useSendPreview.getState().background === task) useSendPreview.setState({ background: null });
  };
}

/** Show the preview; resolves true on Send, false on Cancel. A newer request cancels an older one. */
export function confirmSend(request: AiRequest, destination: string): Promise<boolean> {
  useSendPreview.getState().pending?.resolve(false);
  return new Promise<boolean>((resolve) => {
    const entry: PendingSend = {
      request,
      destination,
      resolve: (ok) => {
        if (useSendPreview.getState().pending === entry) useSendPreview.setState({ pending: null });
        resolve(ok);
      },
    };
    useSendPreview.setState({ pending: entry });
  });
}
