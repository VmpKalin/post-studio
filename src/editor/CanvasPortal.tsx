/**
 * Lets tool overlays (which render inside the SVG) put HTML UI (floating bars, hints) over the canvas.
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let host: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function setPortalHost(el: HTMLElement | null): void {
  if (host === el) return;
  host = el;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function CanvasPortal({ children }: { children: ReactNode }) {
  const el = useSyncExternalStore(subscribe, () => host);
  return el ? createPortal(children, el) : null;
}
