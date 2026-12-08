/**
 * Lazy ML model loading shared by all smart features.
 *
 * Rules (Phase 3): models load only when a feature needs them, the user sees the download size and agrees
 * once per model, files come from official CDNs straight into this browser and are cached for offline use
 * (Cache API here, plus the service worker runtime cache in production). Images never leave the device.
 */
import { create } from 'zustand';

export interface ModelSpec {
  /** Stable id, also the consent key. */
  id: string;
  /** i18n key for the human name ("Face detection"). */
  labelKey: string;
  /** Approximate total download in bytes (shown before the first download). */
  bytes: number;
  /** i18n key: what the model is used for, one sentence. */
  purposeKey?: string;
}

/** MediaPipe Tasks wasm runtime, same version as the npm package. */
export const MEDIAPIPE_WASM_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';

const CONSENT_KEY = 'ps.models.consent';
const CACHE_NAME = 'ps-models';

function readConsent(): Record<string, true> {
  try {
    return JSON.parse(localStorage.getItem(CONSENT_KEY) ?? '{}') as Record<string, true>;
  } catch {
    return {};
  }
}

export function hasModelConsent(id: string): boolean {
  return !!readConsent()[id];
}

/** Forget all consents (used by settings "clear downloaded models"). */
export function clearModelConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* ignore */
  }
}

interface ConsentRequest {
  spec: ModelSpec;
  resolve(ok: boolean): void;
}

/** Pending consent prompt, rendered by <ModelConsentHost/>. */
export const useModelConsent = create<{ pending: ConsentRequest | null }>(() => ({ pending: null }));

/**
 * Ask once per model: resolves true when the user agrees (or agreed earlier), false when they decline.
 * Concurrent calls for the same model share one prompt.
 */
const inflight = new Map<string, Promise<boolean>>();
export function ensureModelConsent(spec: ModelSpec): Promise<boolean> {
  if (hasModelConsent(spec.id)) return Promise.resolve(true);
  const existing = inflight.get(spec.id);
  if (existing) return existing;
  const p = new Promise<boolean>((resolve) => {
    useModelConsent.setState({
      pending: {
        spec,
        resolve: (ok) => {
          if (ok) {
            try {
              localStorage.setItem(CONSENT_KEY, JSON.stringify({ ...readConsent(), [spec.id]: true }));
            } catch {
              /* ignore */
            }
          }
          useModelConsent.setState({ pending: null });
          inflight.delete(spec.id);
          resolve(ok);
        },
      },
    });
  });
  inflight.set(spec.id, p);
  return p;
}

/** Fetch a model file with the Cache API (works offline after the first download). */
export async function fetchModelFile(
  url: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE_NAME).catch(() => null) : null;
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok || !res.body) throw new Error(`model download failed: ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(loaded, total);
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } }));
  return buf.buffer;
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
