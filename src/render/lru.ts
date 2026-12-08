/**
 * Small LRU with an entry cap, a byte budget, pinning (pinned entries are never evicted) and a
 * dispose callback (close bitmaps, free canvases).
 */
interface Slot<V> {
  value: V;
  bytes: number;
  pins: number;
}

export class Lru<V> {
  private map = new Map<string, Slot<V>>();
  private bytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
    private readonly dispose: (v: V) => void = () => {},
  ) {}

  get size(): number {
    return this.map.size;
  }

  get totalBytes(): number {
    return this.bytes;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  /** Read without touching recency. */
  peek(key: string): V | undefined {
    return this.map.get(key)?.value;
  }

  get(key: string): V | undefined {
    const s = this.map.get(key);
    if (!s) return undefined;
    this.map.delete(key);
    this.map.set(key, s);
    return s.value;
  }

  set(key: string, value: V, bytes = 0): void {
    const old = this.map.get(key);
    let pins = 0;
    if (old) {
      pins = old.pins;
      this.map.delete(key);
      this.bytes -= old.bytes;
      if (old.value !== value) this.dispose(old.value);
    }
    this.map.set(key, { value, bytes, pins });
    this.bytes += bytes;
    this.evict();
  }

  pin(key: string): boolean {
    const s = this.map.get(key);
    if (!s) return false;
    s.pins++;
    return true;
  }

  /** Returns remaining pins (or -1 if absent). Evicts if the cache is over budget. */
  unpin(key: string): number {
    const s = this.map.get(key);
    if (!s) return -1;
    s.pins = Math.max(0, s.pins - 1);
    this.evict();
    return this.map.get(key)?.pins ?? 0;
  }

  delete(key: string): void {
    const s = this.map.get(key);
    if (!s) return;
    this.map.delete(key);
    this.bytes -= s.bytes;
    this.dispose(s.value);
  }

  clear(): void {
    for (const s of this.map.values()) this.dispose(s.value);
    this.map.clear();
    this.bytes = 0;
  }

  private evict(): void {
    if (this.map.size <= this.maxEntries && this.bytes <= this.maxBytes) return;
    for (const [key, s] of this.map) {
      if (this.map.size <= this.maxEntries && this.bytes <= this.maxBytes) break;
      if (s.pins > 0) continue;
      this.map.delete(key);
      this.bytes -= s.bytes;
      this.dispose(s.value);
    }
  }
}
