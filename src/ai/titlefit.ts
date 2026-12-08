/**
 * Title fitter logic: does a text fit its box at the current font size, how many characters roughly fit,
 * and which model options to show. Measurement is injectable so this is testable without a canvas.
 */
import type { TextLayer } from '@/core/types';
import { layoutText, type MeasureFn } from '@/render/text';

const WIDE = 1e7;

function layerWith(layer: TextLayer, text: string, width = layer.transform.width): TextLayer {
  return { ...layer, text, autoFit: false, transform: { ...layer.transform, width } };
}

/** Width of a single word (no wrapping) at the layer's font size. */
function singleLineWidth(layer: TextLayer, text: string, measure?: MeasureFn): number {
  return layoutText(layerWith(layer, text, WIDE), measure).width;
}

/**
 * True when `text` fits the layer box at the layer's font size (ignores autoFit shrinking):
 * the wrapped block is not taller than the box and no word had to be broken.
 */
export function textFits(layer: TextLayer, text: string, measure?: MeasureFn): boolean {
  const t = text.trim();
  if (!t) return true;
  const layout = layoutText(layerWith(layer, t), measure);
  if (layout.height > layer.transform.height + 0.5) return false;
  const shown = layer.uppercase ? t.toUpperCase() : t;
  for (const word of shown.split(/\s+/)) {
    if (word && singleLineWidth(layer, word, measure) > layer.transform.width + 0.5) return false;
  }
  return true;
}

/** The title is too big for its box at the current font size. */
export function isOverflowing(layer: TextLayer, measure?: MeasureFn): boolean {
  return !textFits(layer, layer.text, measure);
}

/** Rough number of characters that fit the box, used as a hint in the prompt. */
export function estimateMaxChars(layer: TextLayer, measure?: MeasureFn): number {
  const text = layer.text.replace(/\s+/g, ' ').trim() || 'Sample title';
  const chars = [...text].length;
  const lineWidth = singleLineWidth(layer, text, measure);
  const avg = lineWidth / Math.max(1, chars) || layer.fontSize * 0.55;
  const lineHeight = Math.max(1, layer.fontSize * layer.lineHeight);
  const lines = Math.max(1, Math.floor((layer.transform.height + 0.5) / lineHeight));
  const perLine = Math.max(1, Math.floor(layer.transform.width / avg));
  // Word wrap wastes space at line ends.
  return Math.max(4, Math.floor(lines * perLine * (lines > 1 ? 0.85 : 0.95)));
}

export interface FitOption {
  text: string;
  fits: boolean;
}

/**
 * Pick up to `n` options: those that fit first (in the model's order), then the shortest of the rest.
 * Duplicates and the unchanged original are dropped.
 */
export function selectFitOptions(
  candidates: string[],
  fits: (text: string) => boolean,
  original: string,
  n = 3,
): FitOption[] {
  const seen = new Set<string>([original.trim().toLowerCase()]);
  const all: FitOption[] = [];
  for (const c of candidates) {
    const text = c.trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    all.push({ text, fits: fits(text) });
  }
  const good = all.filter((o) => o.fits);
  const bad = all.filter((o) => !o.fits).sort((a, b) => a.text.length - b.text.length);
  return [...good, ...bad].slice(0, n);
}
