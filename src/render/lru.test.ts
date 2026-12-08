import { describe, expect, it } from 'vitest';
import { Lru } from './lru';

describe('Lru', () => {
  it('evicts least recently used and disposes', () => {
    const disposed: string[] = [];
    const c = new Lru<string>(2, Infinity, (v) => disposed.push(v));
    c.set('a', 'A');
    c.set('b', 'B');
    c.get('a');
    c.set('c', 'C');
    expect(c.has('b')).toBe(false);
    expect(disposed).toEqual(['B']);
    expect(c.has('a') && c.has('c')).toBe(true);
  });

  it('respects the byte budget', () => {
    const c = new Lru<number>(10, 100);
    c.set('a', 1, 60);
    c.set('b', 2, 60);
    expect(c.has('a')).toBe(false);
    expect(c.totalBytes).toBe(60);
  });

  it('never evicts pinned entries', () => {
    const c = new Lru<number>(1, Infinity);
    c.set('a', 1);
    c.pin('a');
    c.set('b', 2);
    expect(c.has('a')).toBe(true);
    expect(c.has('b')).toBe(false);
    expect(c.unpin('a')).toBe(0);
    c.set('b', 2);
    expect(c.has('a')).toBe(false);
    expect(c.has('b')).toBe(true);
  });
});
