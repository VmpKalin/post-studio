/** "Copy post": post text, hashtags and alt texts as one plain text block. Pure. */
import { stripEmoji } from './emoji';

export interface CopyPostInput {
  post: string;
  hashtags: string[];
  /** Alt text per artboard, in artboard order; empty ones are skipped. */
  altTexts: { name: string; text: string }[];
  /** Localized heading for the alt text block, e.g. "Alt text". */
  altHeading: string;
}

export function buildCopyPost(input: CopyPostInput): string {
  const parts: string[] = [];
  const post = stripEmoji(input.post).trim();
  if (post) parts.push(post);
  const tags = input.hashtags.map((h) => h.trim()).filter(Boolean);
  if (tags.length) parts.push(tags.join(' '));
  const alts = input.altTexts.filter((a) => a.text.trim());
  if (alts.length) {
    const lines =
      alts.length === 1
        ? [alts[0]!.text.trim()]
        : alts.map((a, i) => `${i + 1}. ${a.name}: ${a.text.trim()}`);
    parts.push([`${input.altHeading}:`, ...lines].join('\n'));
  }
  return parts.join('\n\n');
}

/** Write text to the clipboard; resolves false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
