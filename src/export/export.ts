/**
 * Export pipeline: full-quality render -> encode (PNG / JPEG / WebP) -> download, zip or clipboard.
 * Everything stays on the device.
 */
import { zipSync, type Zippable } from 'fflate';
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument } from '@/core/types';
import {
  canvasToBlob,
  context2d,
  disposeCanvas,
  makeCanvas,
  renderArtboardCanvas,
  type AnyCanvas,
} from './render';
import {
  computeExportSize,
  exportFileName,
  extForMime,
  extrapolateBytes,
  FORMAT_MIME,
  type ExportFormat,
} from './sizing';

export interface ExportOptions {
  format: ExportFormat;
  /** 0..1, used for JPEG and WebP. */
  quality: number;
  /** Output px per artboard px (clamped to the max side). */
  scale: number;
}

export interface ExportedFile {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  /** True when the browser could not encode the requested format and returned PNG instead. */
  formatFallback: boolean;
}

/** Copy onto an opaque background (JPEG has no alpha; transparent pixels would turn black). */
function flatten(src: AnyCanvas, color = '#ffffff'): AnyCanvas {
  const out = makeCanvas(src.width, src.height);
  const ctx = context2d(out);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0);
  return out;
}

async function encode(canvas: AnyCanvas, format: ExportFormat, quality: number): Promise<Blob> {
  const type = FORMAT_MIME[format];
  if (format === 'jpeg') {
    const flat = flatten(canvas);
    try {
      return await canvasToBlob(flat, type, quality);
    } finally {
      disposeCanvas(flat);
    }
  }
  return canvasToBlob(canvas, type, format === 'png' ? undefined : quality);
}

function requireArtboard(doc: PostDocument, artboardId: Id) {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  return ab;
}

/** Render one artboard at full quality and encode it. */
export async function exportArtboard(doc: PostDocument, artboardId: Id, opts: ExportOptions): Promise<Blob> {
  return (await exportArtboardFile(doc, artboardId, opts)).blob;
}

export async function exportArtboardFile(
  doc: PostDocument,
  artboardId: Id,
  opts: ExportOptions,
): Promise<ExportedFile> {
  const ab = requireArtboard(doc, artboardId);
  const size = computeExportSize(ab, { scale: opts.scale });
  const canvas = await renderArtboardCanvas(doc, artboardId, { scale: size.scale, quality: 'full' });
  try {
    const blob = await encode(canvas, opts.format, opts.quality);
    const index = doc.artboards.findIndex((a) => a.id === artboardId);
    const real = { width: canvas.width, height: canvas.height };
    return {
      blob,
      fileName: exportFileName(doc.name, index, real, extForMime(blob.type)),
      ...real,
      formatFallback: blob.type !== FORMAT_MIME[opts.format],
    };
  } finally {
    disposeCanvas(canvas);
  }
}

/** Export every artboard (one at a time to bound memory) into one zip Blob. */
export async function exportAllZip(
  doc: PostDocument,
  opts: ExportOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const files: Zippable = {};
  const total = doc.artboards.length;
  onProgress?.(0, total);
  for (let i = 0; i < total; i++) {
    const ab = doc.artboards[i]!;
    const f = await exportArtboardFile(doc, ab.id, opts);
    // Encoded images do not shrink further: store them (level 0).
    files[f.fileName] = [new Uint8Array(await f.blob.arrayBuffer()), { level: 0 }];
    onProgress?.(i + 1, total);
  }
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

/* ---------- Download ---------- */

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoke after the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------- Preview and size estimate ---------- */

const TRIAL_MAX_SIDE = 1200;

/** Small proxy-quality render for previews. */
export async function renderPreview(doc: PostDocument, artboardId: Id, maxSide: number): Promise<AnyCanvas> {
  const ab = requireArtboard(doc, artboardId);
  const scale = Math.min(1, maxSide / Math.max(ab.width, ab.height));
  return renderArtboardCanvas(doc, artboardId, { scale, quality: 'proxy' });
}

/** Approximate encoded size: trial-encode a smaller proxy render and extrapolate by pixel count. */
export async function estimateExportBytes(
  doc: PostDocument,
  artboardId: Id,
  opts: ExportOptions,
): Promise<number> {
  const ab = requireArtboard(doc, artboardId);
  const target = computeExportSize(ab, { scale: opts.scale });
  const trialScale = Math.min(target.scale, TRIAL_MAX_SIDE / Math.max(ab.width, ab.height));
  const canvas = await renderArtboardCanvas(doc, artboardId, { scale: trialScale, quality: 'proxy' });
  try {
    const blob = await encode(canvas, opts.format, opts.quality);
    return extrapolateBytes(blob.size, { width: canvas.width, height: canvas.height }, target);
  } finally {
    disposeCanvas(canvas);
  }
}
