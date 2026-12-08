/// <reference lib="webworker" />
/**
 * Image decode worker. Decodes a Blob with createImageBitmap (EXIF orientation applied),
 * reports the original size and returns either a downscaled proxy or the full bitmap (transferred).
 */
import { proxySize, type DecodeRequest, type DecodeResponse } from './decode.protocol';
import { decodeBlob, resizeBitmap } from './resize';

const scope = self as unknown as DedicatedWorkerGlobalScope;

async function handle(req: DecodeRequest): Promise<DecodeResponse> {
  if (typeof createImageBitmap !== 'function') {
    return { id: req.id, ok: false, code: 'unsupported-env', message: 'createImageBitmap is missing' };
  }
  let full: ImageBitmap;
  try {
    full = await decodeBlob(req.blob);
  } catch (err) {
    return { id: req.id, ok: false, code: 'decode-failed', message: String(err) };
  }
  const { width, height } = full;
  if (req.mode === 'full') return { id: req.id, ok: true, bitmap: full, width, height };
  const size = proxySize(width, height, req.maxSide);
  if (size.width === width && size.height === height) {
    return { id: req.id, ok: true, bitmap: full, width, height };
  }
  try {
    const proxy = await resizeBitmap(full, size.width, size.height);
    return { id: req.id, ok: true, bitmap: proxy, width, height };
  } catch (err) {
    return { id: req.id, ok: false, code: 'unsupported-env', message: String(err) };
  } finally {
    full.close();
  }
}

scope.onmessage = (e: MessageEvent<DecodeRequest>) => {
  void handle(e.data).then((res) => {
    if (res.ok) scope.postMessage(res, [res.bitmap]);
    else scope.postMessage(res);
  });
};
