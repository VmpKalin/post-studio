/** Messages between the main thread and decode.worker.ts. */

export type DecodeMode = 'proxy' | 'full';

export interface DecodeRequest {
  id: number;
  blob: Blob;
  mode: DecodeMode;
  /** Long side limit for proxies. */
  maxSide: number;
}

export type DecodeErrorCode = 'unsupported-env' | 'decode-failed';

export type DecodeResponse =
  | { id: number; ok: true; bitmap: ImageBitmap; width: number; height: number }
  | { id: number; ok: false; code: DecodeErrorCode; message: string };

/** Size of a proxy that fits a long side limit, never upscaled. */
export function proxySize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const s = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * s)),
    height: Math.max(1, Math.round(height * s)),
  };
}
