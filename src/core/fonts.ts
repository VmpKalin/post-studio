/**
 * Bundled font families. CSS for each is imported in src/styles/fonts.ts (woff2 is only downloaded when used).
 * `css` is the exact font-family name to use in canvas `ctx.font` and in CSS.
 */
export interface FontFamilyDef {
  id: string;
  label: string;
  css: string;
  weights: number[];
  mono?: boolean;
}

export const FONT_FAMILIES: FontFamilyDef[] = [
  { id: 'manrope', label: 'Manrope', css: 'Manrope Variable', weights: [200, 300, 400, 500, 600, 700, 800] },
  {
    id: 'inter',
    label: 'Inter',
    css: 'Inter Variable',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  },
  {
    id: 'montserrat',
    label: 'Montserrat',
    css: 'Montserrat Variable',
    weights: [100, 200, 300, 400, 500, 600, 700, 800, 900],
  },
  {
    id: 'unbounded',
    label: 'Unbounded',
    css: 'Unbounded Variable',
    weights: [200, 300, 400, 500, 600, 700, 800, 900],
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    css: 'JetBrains Mono Variable',
    weights: [100, 200, 300, 400, 500, 600, 700, 800],
    mono: true,
  },
];

export const DEFAULT_FONT_ID = 'manrope';

export function fontCss(id: string): string {
  const f = FONT_FAMILIES.find((x) => x.id === id);
  return f ? `"${f.css}", system-ui, sans-serif` : 'system-ui, sans-serif';
}

/** Canvas font shorthand for a text layer. */
export function canvasFont(familyId: string, size: number, weight: number, italic = false): string {
  return `${italic ? 'italic ' : ''}${weight} ${size}px ${fontCss(familyId)}`;
}

/** Make sure a font face is loaded before canvas drawing. Resolves quickly when already loaded. */
export async function ensureFont(familyId: string, weight: number, italic = false): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await document.fonts.load(canvasFont(familyId, 32, weight, italic), 'AaЯяЇїІіЄєҐґ');
  } catch {
    /* ignore: canvas falls back to system font */
  }
}
