/**
 * Defensive emoji stripping for model output. The prompts already forbid emoji; this makes sure none slip
 * into titles, post text, hashtags or alt text. Keeps letters of every script (Cyrillic included), digits,
 * punctuation and the common text symbols (c) (r) (tm).
 */

// Pictographs, flags, skin tones, variation selector 16, keycap combiner, tag characters (subdivision flags).
const EMOJI =
  /(?![©®™])[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]|\u{FE0F}|\u{20E3}/gu;
// Zero width joiner left between removed pictographs.
const ORPHAN_ZWJ = /‍+/g;

/** Remove emoji from a string and tidy the whitespace they leave behind. */
export function stripEmoji(text: string): string {
  if (!text) return text;
  const out = text.replace(EMOJI, '').replace(ORPHAN_ZWJ, '');
  if (out === text) return text;
  return out
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/[ \t]+$/g, '')
        .replace(/^ (?=\S)/, ''),
    )
    .join('\n')
    .trim();
}

/** True when the string contains at least one emoji. */
export function hasEmoji(text: string): boolean {
  EMOJI.lastIndex = 0;
  const found = EMOJI.test(text);
  EMOJI.lastIndex = 0;
  return found;
}
