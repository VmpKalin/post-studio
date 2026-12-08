/// <reference lib="webworker" />
import { findCalmRegionInPixels, type CalmOptions, type CalmResult } from './calm';

export interface CalmRequest {
  id: number;
  data: Uint8ClampedArray;
  width: number;
  height: number;
  options: CalmOptions;
}

export interface CalmResponse {
  id: number;
  result?: CalmResult | null;
  error?: string;
}

self.onmessage = (e: MessageEvent<CalmRequest>) => {
  const { id, data, width, height, options } = e.data;
  try {
    const result = findCalmRegionInPixels({ data, width, height }, options);
    (self as unknown as Worker).postMessage({ id, result } satisfies CalmResponse);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) } satisfies CalmResponse);
  }
};
