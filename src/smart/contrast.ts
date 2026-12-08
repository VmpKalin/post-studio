/**
 * Text contrast check against real rendered pixels, and the choice of a fix color.
 * Pure functions, unit tested. The caller renders the artboard without the text, samples the pixels
 * under the text box and passes them here.
 *
 * A background is rarely uniform, so the reported ratio is a low percentile over the sampled pixels:
 * "at least 90 % of the area behind the text reaches this contrast".
 */
import { contrastRatio, hexToRgb, parseColor, relativeLuminance, rgbToHex, type RGB } from './color';

export interface Rgba {
  rgb: RGB;
  alpha: number;
}

/** Parse "#rgb", "#rrggbb", "#rrggbbaa" or "rgb(a)(...)" with alpha. */
export function parseRgba(c: string): Rgba | null {
  const s = c.trim();
  const m8 = /^#?([0-9a-f]{8})$/i.exec(s);
  if (m8) {
    const n = parseInt(m8[1]!, 16);
    return { rgb: [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255], alpha: (n & 255) / 255 };
  }
  const hex = hexToRgb(s);
  if (hex) return { rgb: hex, alpha: 1 };
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/i.exec(s);
  if (!m) {
    const rgb = parseColor(s);
    return rgb ? { rgb, alpha: 1 } : null;
  }
  let alpha = 1;
  if (m[4] !== undefined) alpha = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { rgb: [+m[1]!, +m[2]!, +m[3]!], alpha: Math.max(0, Math.min(1, alpha)) };
}

/** WCAG large text: at least 24 CSS px, or 18.66 CSS px bold. */
export function isLargeText(cssPx: number, weight: number): boolean {
  return cssPx >= 24 || (weight >= 700 && cssPx >= 18.66);
}

export function requiredContrast(large: boolean): number {
  return large ? 3 : 4.5;
}

/**
 * Social visuals are seen scaled down in a feed. Text size in artboard px is converted to the CSS px it
 * occupies on a phone feed (`feedWidth` CSS px wide), never scaled up.
 */
export function displayedTextPx(fontSize: number, artboardWidth: number, feedWidth = 400): number {
  return fontSize * Math.min(1, feedWidth / Math.max(1, artboardWidth));
}

/**
 * Relative luminances of up to `maxSamples` pixels of an RGBA buffer. Transparent pixels count as
 * `base` (what is below the artboard, white by default). An optional `overlay` (a semi-transparent
 * pill) is composited on top.
 */
export function sampleLuminances(
  data: Uint8ClampedArray,
  maxSamples = 4000,
  overlay?: Rgba | null,
  base: RGB = [255, 255, 255],
): Float32Array {
  const total = data.length >> 2;
  const step = Math.max(1, Math.floor(total / maxSamples));
  const out = new Float32Array(Math.ceil(total / step));
  let n = 0;
  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    const a = data[o + 3]! / 255;
    let r = data[o]! * a + base[0] * (1 - a);
    let g = data[o + 1]! * a + base[1] * (1 - a);
    let b = data[o + 2]! * a + base[2] * (1 - a);
    if (overlay) {
      const oa = overlay.alpha;
      r = overlay.rgb[0] * oa + r * (1 - oa);
      g = overlay.rgb[1] * oa + g * (1 - oa);
      b = overlay.rgb[2] * oa + b * (1 - oa);
    }
    out[n++] = relativeLuminance([r, g, b]);
  }
  return out.subarray(0, n);
}

export interface ContrastMeasure {
  /** Contrast reached by at least (1 - percentile) of the background, 1..21. */
  ratio: number;
  /** Median contrast. */
  median: number;
}

function ratioL(a: number, b: number): number {
  return a > b ? (a + 0.05) / (b + 0.05) : (b + 0.05) / (a + 0.05);
}

/** Contrast of a text color over sampled background luminances. */
export function measureContrast(text: RGB, lums: Float32Array, percentile = 0.1): ContrastMeasure {
  if (!lums.length) return { ratio: 21, median: 21 };
  const lt = relativeLuminance(text);
  const ratios = Float32Array.from(lums, (l) => ratioL(lt, l)).sort();
  const at = (p: number) => ratios[Math.min(ratios.length - 1, Math.max(0, Math.floor(p * ratios.length)))]!;
  return { ratio: at(percentile), median: at(0.5) };
}

export interface FixChoice {
  color: string;
  ratio: number;
  source: 'palette' | 'bw';
  /** Set when no text color alone is enough: put a solid pill of this color behind the text. */
  pill?: string;
}

export const NEAR_BLACK = '#111111';
export const NEAR_WHITE = '#ffffff';

/**
 * Pick a fix color: the most readable palette color that reaches `required`; otherwise near black or
 * white, whichever is stronger; if even that fails (busy mid-tone background), that color plus a pill
 * of the opposite color.
 */
export function chooseFixColor(lums: Float32Array, palette: string[], required: number): FixChoice {
  let best: FixChoice | null = null;
  for (const c of palette) {
    const rgb = parseColor(c);
    if (!rgb) continue;
    const { ratio } = measureContrast(rgb, lums);
    if (ratio >= required && (!best || ratio > best.ratio))
      best = { color: rgbToHex(rgb), ratio, source: 'palette' };
  }
  if (best) return best;
  const white = measureContrast([255, 255, 255], lums).ratio;
  const black = measureContrast([17, 17, 17], lums).ratio;
  const useWhite = white >= black;
  const color = useWhite ? NEAR_WHITE : NEAR_BLACK;
  const ratio = Math.max(white, black);
  if (ratio >= required) return { color, ratio, source: 'bw' };
  const pill = useWhite ? NEAR_BLACK : NEAR_WHITE;
  return { color, ratio: contrastRatio(hexToRgb(color)!, hexToRgb(pill)!), source: 'bw', pill };
}
