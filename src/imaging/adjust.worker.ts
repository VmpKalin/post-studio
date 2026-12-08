/** Module worker: runs image adjustments off the main thread. Buffers are transferred both ways. */
import type { ImageAdjustments } from '@/core/types';
import { applyAdjustments } from './adjust';
import { exposeRpc } from './rpc';
import type { AdjustPayload } from './index';

exposeRpc({
  adjust: (payload) => {
    const p = payload as AdjustPayload;
    const data = new Uint8ClampedArray(p.buffer);
    applyAdjustments({ data, width: p.width, height: p.height }, p.adj as ImageAdjustments);
    return { result: p.buffer, transfer: [p.buffer] };
  },
});
