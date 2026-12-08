/**
 * Batch mode planning (pure): which photo and which text go into each generated design, and the file
 * names in the zip. One design per photo; row i of the titles feeds design i.
 */
import { slugify } from '@/export/sizing';
import type { SlotSpec } from '../types';

export type TextRow = Record<string, string>;

/** Parse one CSV line set (RFC 4180-ish: quotes, doubled quotes, separators , ; or tab). */
export function parseCsv(text: string, sep?: string): string[][] {
  const src = text.replace(/\r\n?/g, '\n');
  const delimiter = sep ?? guessSeparator(src.split('\n', 1)[0] ?? '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function guessSeparator(firstLine: string): string {
  const counts = [',', ';', '\t'].map((s) => [s, firstLine.split(s).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 0 ? counts[0]![0] : ',';
}

const norm = (s: string) => s.trim().toLowerCase();

/** Header cell -> slot key, matching slot keys or labels (case-insensitive). */
function matchHeader(cell: string, slots: SlotSpec[], labelOf: (s: SlotSpec) => string): string | null {
  const c = norm(cell);
  if (!c) return null;
  const hit = slots.find((s) => norm(s.key) === c || norm(labelOf(s)) === c);
  return hit ? hit.key : null;
}

/**
 * Titles input -> one text row per design. CSV with a header row whose cells name text slots maps
 * columns to slots; anything else is one title per non-empty line for `titleSlot`.
 */
export function parseTitles(
  text: string,
  textSlots: SlotSpec[],
  titleSlot: string | null,
  labelOf: (s: SlotSpec) => string = (s) => s.label ?? s.key,
): TextRow[] {
  if (!text.trim()) return [];
  const rows = parseCsv(text);
  const header = rows[0] ?? [];
  if (rows.length > 1 && header.length > 1) {
    const keys = header.map((h) => matchHeader(h, textSlots, labelOf));
    if (keys.some(Boolean)) {
      return rows.slice(1).map((r) => {
        const out: TextRow = {};
        keys.forEach((k, i) => {
          if (k && r[i] !== undefined) out[k] = r[i]!.trim();
        });
        return out;
      });
    }
  }
  if (!titleSlot) return [];
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ [titleSlot]: l }));
}

export interface BatchJob {
  index: number;
  /** Index into the picked photos. */
  photo: number;
  /** Text slot values for this design (shared values overridden by the row). */
  text: TextRow;
  fileName: string;
}

export interface BatchPlanInput {
  photoNames: string[];
  rows: TextRow[];
  /** Values shared by every design (the "shared content" form). */
  common: TextRow;
  /** Extension without dot. */
  ext: string;
  /** Upper bound of designs per run. */
  max?: number;
}

export const BATCH_MAX = 200;

/** One job per photo, in order. Rows beyond the photos are ignored; photos beyond the rows use the shared text. */
export function planBatch(input: BatchPlanInput): BatchJob[] {
  const n = Math.min(input.photoNames.length, input.max ?? BATCH_MAX);
  const width = String(n).length;
  const used = new Set<string>();
  const jobs: BatchJob[] = [];
  for (let i = 0; i < n; i++) {
    const row = input.rows[i] ?? {};
    const text: TextRow = { ...input.common };
    for (const [k, v] of Object.entries(row)) if (v.trim()) text[k] = v;
    const title = Object.values(row).find((v) => v.trim()) ?? '';
    const base = slugify(title || input.photoNames[i]!.replace(/\.[^.]+$/, ''), 'design').slice(0, 48);
    let name = `${String(i + 1).padStart(width, '0')}-${base}`;
    while (used.has(name)) name += '-x';
    used.add(name);
    jobs.push({ index: i, photo: i, text, fileName: `${name}.${input.ext}` });
  }
  return jobs;
}

/** Default photo slot for batch mode: the first required one, else the first one. */
export function defaultPhotoSlot(slots: SlotSpec[]): string | null {
  const photos = slots.filter((s) => s.kind === 'photo');
  return (photos.find((s) => !s.optional) ?? photos[0])?.key ?? null;
}

/** Default slot for one-title-per-line input: a slot called "title", else the first text slot. */
export function defaultTitleSlot(slots: SlotSpec[]): string | null {
  const texts = slots.filter((s) => s.kind === 'text' && !s.code);
  return (texts.find((s) => s.key === 'title') ?? texts[0])?.key ?? null;
}
