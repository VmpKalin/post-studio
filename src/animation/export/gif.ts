/**
 * Animated GIF via gifenc. One shared 256-color palette is quantized from a few sample frames (no palette
 * flicker between frames, smaller file), then every frame is mapped to it. Size, frame rate and length are
 * capped (see timing.ts) because GIF grows quickly. GIF has no audio.
 */
import type { Palette } from 'gifenc';
import { frameCount, frameTime, gifDelays } from '../timing';
import {
  createFrameCanvas,
  frameContext,
  throwIfAborted,
  yieldToUi,
  type FrameRenderer,
  type FrameSource,
} from './frames';
import type { EncodeOptions } from './video';

const SAMPLE_FRAMES = 6;
/** Pixels per sample frame fed to the quantizer (subsampled). */
const SAMPLE_PIXELS = 60_000;

function subsample(data: Uint8ClampedArray, maxPixels: number): Uint8Array {
  const px = data.length / 4;
  const step = Math.max(1, Math.floor(px / maxPixels));
  const out = new Uint8Array(Math.ceil(px / step) * 4);
  let o = 0;
  for (let p = 0; p < px; p += step) {
    const i = p * 4;
    out[o++] = data[i]!;
    out[o++] = data[i + 1]!;
    out[o++] = data[i + 2]!;
    out[o++] = 255;
  }
  return out.subarray(0, o);
}

export async function encodeGif(
  src: FrameSource,
  renderer: FrameRenderer,
  opts: Omit<EncodeOptions, 'audio'> & { loop: boolean },
): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const canvas = createFrameCanvas(src.width, src.height);
  const ctx = frameContext(canvas, true);
  const total = frameCount(opts.durationMs, opts.fps);
  const delays = gifDelays(total, opts.fps);
  const sampleCount = Math.min(SAMPLE_FRAMES, total);
  // The palette pass renders a few frames too: count it in the progress.
  const steps = total + sampleCount;
  let done = 0;
  const grab = async (t: number) => {
    await renderer.draw(ctx, t);
    return ctx.getImageData(0, 0, src.width, src.height).data;
  };
  try {
    const samples: Uint8Array[] = [];
    for (let s = 0; s < sampleCount; s++) {
      throwIfAborted(opts.signal);
      const i = sampleCount === 1 ? 0 : Math.round((s * (total - 1)) / (sampleCount - 1));
      samples.push(subsample(await grab(frameTime(i, opts.fps)), SAMPLE_PIXELS));
      opts.onProgress?.({ done: ++done, total: steps });
      await yieldToUi();
    }
    const joined = new Uint8Array(samples.reduce((n, s) => n + s.length, 0));
    let off = 0;
    for (const s of samples) {
      joined.set(s, off);
      off += s.length;
    }
    const palette: Palette = quantize(joined, 256);
    const gif = GIFEncoder();
    for (let i = 0; i < total; i++) {
      throwIfAborted(opts.signal);
      const data = await grab(frameTime(i, opts.fps));
      const index = applyPalette(data, palette);
      gif.writeFrame(index, src.width, src.height, {
        palette: i === 0 ? palette : undefined,
        delay: delays[i],
        repeat: opts.loop ? 0 : -1,
      });
      opts.onProgress?.({ done: ++done, total: steps });
      await yieldToUi();
    }
    gif.finish();
    return new Blob([gif.bytesView() as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}
