/** Small color helpers for the UI controls. Pure, no DOM. */

export interface RGBA {
  r: number; // 0..255
  g: number;
  b: number;
  a: number; // 0..1
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Parse #rgb, #rgba, #rrggbb, #rrggbbaa, rgb(), rgba(). Returns null for anything else. */
export function parseColor(input: string): RGBA | null {
  const s = input.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? Math.round((n(6) / 255) * 1000) / 1000 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const parts = m[1]!.split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const ch = (p: string) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p));
    const [r, g, b] = parts.slice(0, 3).map(ch) as [number, number, number];
    let a = 1;
    if (parts[3] !== undefined)
      a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    if ([r, g, b, a].some((v) => Number.isNaN(v))) return null;
    return {
      r: clamp(Math.round(r), 0, 255),
      g: clamp(Math.round(g), 0, 255),
      b: clamp(Math.round(b), 0, 255),
      a: clamp(a, 0, 1),
    };
  }
  return null;
}

const hex2 = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');

/** "#rrggbb" (alpha ignored). */
export function toHex(c: RGBA): string {
  return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

/** Canonical CSS string: "#rrggbb" when opaque, "rgba(r,g,b,a)" otherwise. */
export function formatColor(c: RGBA): string {
  if (c.a >= 1) return toHex(c);
  const a = Math.round(clamp(c.a, 0, 1) * 100) / 100;
  return `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${a})`;
}

/** Replace the alpha of a CSS color string. */
export function withAlpha(color: string, a: number): string {
  const c = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 };
  return formatColor({ ...c, a });
}

/** Normalize user typed hex ("fff", "#FFF", "ff0000") to a CSS color, or null if invalid. */
export function normalizeHexInput(input: string, keepAlpha = 1): string | null {
  const c = parseColor(input.startsWith('#') || /^[0-9a-f]+$/i.test(input) ? input : '');
  if (!c) return null;
  return formatColor(input.replace('#', '').length > 6 ? c : { ...c, a: keepAlpha });
}

/** Relative luminance 0..1, used to pick readable text on swatches. */
export function luminance(color: string): number {
  const c = parseColor(color);
  if (!c) return 1;
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/* ---------- Recent colors (localStorage) ---------- */

const RECENT_KEY = 'ps.recentColors';
const RECENT_MAX = 12;

export function getRecentColors(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecentColor(color: string): string[] {
  const list = [color, ...getRecentColors().filter((c) => c.toLowerCase() !== color.toLowerCase())].slice(
    0,
    RECENT_MAX,
  );
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
  return list;
}
