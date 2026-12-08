import { describe, expect, it } from 'vitest';
import { eventToKey, isMac } from './shortcuts';

const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);
const mod = isMac ? { metaKey: true } : { ctrlKey: true };

describe('eventToKey', () => {
  it('uses physical keys for letters on non-Latin layouts', () => {
    expect(eventToKey(ev({ key: 'м', code: 'KeyV' }))).toBe('v');
    expect(eventToKey(ev({ key: 'я', code: 'KeyZ', ...mod }))).toBe('mod+z');
    expect(eventToKey(ev({ key: 'Я', code: 'KeyZ', shiftKey: true, ...mod }))).toBe('shift+mod+z');
  });

  it('keeps shift for digits and brackets', () => {
    expect(eventToKey(ev({ key: '!', code: 'Digit1', shiftKey: true }))).toBe('shift+1');
    expect(eventToKey(ev({ key: '}', code: 'BracketRight', shiftKey: true, ...mod }))).toBe('shift+mod+]');
  });

  it('treats shifted symbols as the symbol itself', () => {
    expect(eventToKey(ev({ key: '?', code: 'Slash', shiftKey: true }))).toBe('?');
    expect(eventToKey(ev({ key: ' ', code: 'Space' }))).toBe('space');
    expect(eventToKey(ev({ key: 'Backspace', code: 'Backspace' }))).toBe('delete');
  });
});
