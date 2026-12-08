/**
 * Central keyboard shortcut registry. Every action registers here so the cheat sheet (`?`) can list it.
 * Key syntax: "mod+z", "shift+mod+z", "v", "delete", "arrowleft", "?", "space". `mod` = Cmd on macOS, Ctrl elsewhere.
 */
export interface Shortcut {
  id: string;
  keys: string[];
  /** i18n key of the action name. */
  labelKey: string;
  /** i18n key of the cheat sheet group. */
  groupKey: string;
  /** Return false to let the event continue (e.g. not applicable right now). */
  run(e: KeyboardEvent): boolean | void;
  /** Also fire while focus is in a text input. */
  allowInInputs?: boolean;
}

const shortcuts = new Map<string, Shortcut>();

export function registerShortcut(s: Shortcut): void {
  shortcuts.set(s.id, s);
}

export function listShortcuts(): Shortcut[] {
  return [...shortcuts.values()];
}

export const isMac =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Normalize a keyboard event into the registry key syntax. */
export function eventToKey(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('mod');
  if (e.altKey) parts.push('alt');
  let key = e.key.toLowerCase();
  // Layout independent letters, digits and brackets (Ukrainian layout, Shift+digit) come from e.code.
  const code = e.code || '';
  let physical = false;
  if (/^Key[A-Z]$/.test(code)) {
    key = code.slice(3).toLowerCase();
    physical = true;
  } else if (/^Digit\d$/.test(code) && (e.shiftKey || e.metaKey || e.ctrlKey)) {
    key = code.slice(5);
    physical = true;
  } else if (code === 'BracketLeft' || code === 'BracketRight') {
    key = code === 'BracketLeft' ? '[' : ']';
    physical = true;
  }
  if (key === ' ') key = 'space';
  if (key === 'backspace') key = 'delete';
  if (key === 'del') key = 'delete';
  // Shift is implied by the character for symbols like "?" and "+".
  const symbol = !physical && key.length === 1 && !/[a-z0-9]/.test(key);
  if (e.shiftKey && !symbol) parts.push('shift');
  parts.push(key);
  // canonical order: shift+mod+alt+key
  const order = ['shift', 'mod', 'alt'];
  return parts.sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9)).join('+');
}

/** Human readable label for a key combo. */
export function formatKeys(keys: string): string {
  return keys
    .split('+')
    .map((k) => {
      switch (k) {
        case 'mod':
          return isMac ? 'Cmd' : 'Ctrl';
        case 'shift':
          return 'Shift';
        case 'alt':
          return isMac ? 'Option' : 'Alt';
        case 'delete':
          return 'Del';
        case 'space':
          return 'Space';
        case 'arrowleft':
          return 'Left';
        case 'arrowright':
          return 'Right';
        case 'arrowup':
          return 'Up';
        case 'arrowdown':
          return 'Down';
        case 'escape':
          return 'Esc';
        default:
          return k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1);
      }
    })
    .join(' + ');
}

function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'range', 'button', 'color', 'file'].includes(el.type);
  }
  return el instanceof HTMLSelectElement;
}

/** Install the global keydown handler. Returns an uninstall function. */
export function installShortcutHandler(target: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing) return;
    const key = eventToKey(e);
    const inInput = isTextInput(e.target);
    for (const s of shortcuts.values()) {
      if (!s.keys.includes(key)) continue;
      if (inInput && !s.allowInInputs) continue;
      const handled = s.run(e);
      if (handled !== false) {
        e.preventDefault();
        return;
      }
    }
  };
  target.addEventListener('keydown', onKey);
  return () => target.removeEventListener('keydown', onKey);
}
