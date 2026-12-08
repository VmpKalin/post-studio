/** Pure export math and naming. Unit tested in sizing.test.ts. */

export type ExportFormat = 'png' | 'jpeg' | 'webp';

export const EXPORT_SCALES = [0.5, 1, 2, 3] as const;
export const MAX_EXPORT_SIDE = 8192;
/** Common upload limit (Instagram, Threads); above it we warn. */
export const SIZE_WARN_BYTES = 8 * 1024 * 1024;

export const FORMAT_MIME: Record<ExportFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

export interface ExportSizeOptions {
  /** Output px per artboard px. Ignored when targetWidth is set. Default 1. */
  scale?: number;
  /** Derive the scale from a desired output width in px. */
  targetWidth?: number;
  /** Clamp the long side. Default MAX_EXPORT_SIDE. */
  maxSide?: number;
}

export interface ExportSize {
  width: number;
  height: number;
  /** Effective scale after target width and clamping. */
  scale: number;
  /** True when the requested size was reduced to fit maxSide. */
  clamped: boolean;
}

export function computeExportSize(
  artboard: { width: number; height: number },
  opts: ExportSizeOptions = {},
): ExportSize {
  const maxSide = opts.maxSide ?? MAX_EXPORT_SIDE;
  let scale =
    opts.targetWidth && opts.targetWidth > 0 ? opts.targetWidth / artboard.width : (opts.scale ?? 1);
  if (!Number.isFinite(scale) || scale <= 0) scale = 1;
  let clamped = false;
  const long = Math.max(artboard.width, artboard.height);
  if (Math.round(long * scale) > maxSide) {
    scale = maxSide / long;
    clamped = true;
  }
  return {
    width: Math.max(1, Math.round(artboard.width * scale)),
    height: Math.max(1, Math.round(artboard.height * scale)),
    scale,
    clamped,
  };
}

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
  ы: 'y',
  э: 'e',
  ё: 'io',
  ъ: '',
  "'": '',
  '’': '',
  ʼ: '',
};

/** File-name-safe slug: Ukrainian transliterated, lowercase, dashes. */
export function slugify(input: string, fallback = 'poststudio'): string {
  const s = input
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return s || fallback;
}

/** e.g. exportFileName('My post', 0, {width:1080,height:1350}, 'png') -> 'my-post-1-1080x1350.png'. */
export function exportFileName(
  projectName: string,
  artboardIndex: number,
  size: { width: number; height: number },
  ext: string,
): string {
  return `${slugify(projectName)}-${artboardIndex + 1}-${size.width}x${size.height}.${ext}`;
}

export function zipFileName(projectName: string): string {
  return `${slugify(projectName)}.zip`;
}

/** Human size in Ukrainian units: "820 КБ", "1,2 МБ". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} КБ`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0).replace('.', ',')} МБ`;
}

/**
 * Estimate the final file size from a trial encode at a smaller size.
 * Encoded size grows roughly with pixel count; PNG/WebP/JPEG all compress large flat areas better,
 * so the estimate is slightly conservative.
 */
export function extrapolateBytes(
  trialBytes: number,
  trial: { width: number; height: number },
  target: { width: number; height: number },
): number {
  const ratio = (target.width * target.height) / Math.max(1, trial.width * trial.height);
  return Math.round(trialBytes * ratio);
}
