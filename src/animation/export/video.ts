/**
 * Video encoding.
 * - WebCodecs + mediabunny: MP4 (H.264 + AAC, or Opus when AAC is not encodable) and WebM (VP9 / VP8 + Opus).
 *   Frames are rendered off-screen one by one (as fast as the encoder accepts them, not in real time).
 * - Fallback when WebCodecs (or the codec) is missing: MediaRecorder on a canvas captureStream. This runs
 *   in real time (a 6 s video takes ~6 s) and writes WebM, or MP4 where MediaRecorder supports it (Safari).
 */
import type { CanvasSource as CanvasSourceT } from 'mediabunny';
import { AUDIO_BITRATE, frameCount, frameTime, videoBitrate } from '../timing';
import {
  createFrameCanvas,
  frameContext,
  throwIfAborted,
  yieldToUi,
  type FrameRenderer,
  type FrameSource,
} from './frames';

export type Encoder = 'webcodecs' | 'recorder';

export interface EncodePlan {
  container: 'mp4' | 'webm';
  encoder: Encoder;
  /** mediabunny codec (webcodecs) or MediaRecorder mime type (recorder). */
  videoCodec: string;
  audioCodec: string | null;
}

export interface Progress {
  done: number;
  total: number;
}

export interface EncodeOptions {
  fps: number;
  durationMs: number;
  audio: AudioBuffer | null;
  onProgress?(p: Progress): void;
  signal?: AbortSignal;
}

const RECORDER_TYPES: { mime: string; container: 'mp4' | 'webm' }[] = [
  { mime: 'video/mp4;codecs=avc1,mp4a.40.2', container: 'mp4' },
  { mime: 'video/mp4', container: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', container: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', container: 'webm' },
  { mime: 'video/webm', container: 'webm' },
];

function hasWebCodecs(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

function canRecord(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype
  );
}

/** Pick the best way to produce `want` at this size. Null when the browser can produce no video at all. */
export async function planEncode(
  want: 'mp4' | 'webm',
  width: number,
  height: number,
  fps: number,
  withAudio: boolean,
): Promise<EncodePlan | null> {
  if (hasWebCodecs()) {
    try {
      const mb = await import('mediabunny');
      const bitrate = videoBitrate(width, height, fps, want);
      const quality = new mb.Quality({ bitrate });
      const order: ('avc' | 'vp9' | 'vp8')[] = want === 'mp4' ? ['avc'] : ['vp9', 'vp8'];
      const vc = await mb.getFirstEncodableVideoCodec(order, { width, height, quality, frameRate: fps });
      if (vc) {
        let ac: string | null = null;
        if (withAudio) {
          const aq = new mb.Quality({ bitrate: AUDIO_BITRATE });
          ac = await mb.getFirstEncodableAudioCodec(want === 'mp4' ? ['aac', 'opus'] : ['opus'], {
            numberOfChannels: 2,
            sampleRate: 48_000,
            quality: aq,
          });
        }
        return { container: want, encoder: 'webcodecs', videoCodec: vc, audioCodec: ac };
      }
    } catch {
      /* fall through to MediaRecorder */
    }
  }
  if (canRecord()) {
    const types = RECORDER_TYPES.filter((t) => MediaRecorder.isTypeSupported(t.mime));
    const pick = types.find((t) => t.container === want) ?? types[0];
    if (pick) {
      return {
        container: pick.container,
        encoder: 'recorder',
        videoCodec: pick.mime,
        audioCodec: withAudio ? 'native' : null,
      };
    }
  }
  return null;
}

/* ---------- WebCodecs + mediabunny ---------- */

async function encodeWebCodecs(
  plan: EncodePlan,
  src: FrameSource,
  renderer: FrameRenderer,
  opts: EncodeOptions,
): Promise<Blob> {
  const mb = await import('mediabunny');
  const canvas = createFrameCanvas(src.width, src.height);
  const ctx = frameContext(canvas);
  const target = new mb.BufferTarget();
  const output = new mb.Output({
    format:
      plan.container === 'mp4'
        ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' })
        : new mb.WebMOutputFormat(),
    target,
  });
  const video: CanvasSourceT = new mb.CanvasSource(canvas, {
    codec: plan.videoCodec as 'avc' | 'vp9' | 'vp8',
    quality: new mb.Quality({ bitrate: videoBitrate(src.width, src.height, opts.fps, plan.container) }),
    keyFrameInterval: 2,
  });
  output.addVideoTrack(video, { frameRate: opts.fps });
  let audioSrc: InstanceType<typeof mb.AudioBufferSource> | null = null;
  if (opts.audio && plan.audioCodec) {
    audioSrc = new mb.AudioBufferSource({
      codec: plan.audioCodec as 'aac' | 'opus',
      quality: new mb.Quality({ bitrate: AUDIO_BITRATE }),
    });
    output.addAudioTrack(audioSrc);
  }
  let finished = false;
  try {
    await output.start();
    // Audio is added without awaiting first so backpressure cannot wait on video that is not there yet.
    const audioDone = audioSrc && opts.audio ? audioSrc.add(opts.audio) : Promise.resolve();
    const total = frameCount(opts.durationMs, opts.fps);
    const dt = 1 / opts.fps;
    for (let i = 0; i < total; i++) {
      throwIfAborted(opts.signal);
      await renderer.draw(ctx, frameTime(i, opts.fps));
      await video.add(i * dt, dt);
      opts.onProgress?.({ done: i + 1, total });
      await yieldToUi();
    }
    await audioDone;
    video.close();
    audioSrc?.close();
    throwIfAborted(opts.signal);
    await output.finalize();
    finished = true;
    if (!target.buffer) throw new Error('Empty output');
    return new Blob([target.buffer], { type: plan.container === 'mp4' ? 'video/mp4' : 'video/webm' });
  } finally {
    if (!finished && output.state !== 'finalized' && output.state !== 'canceled')
      await output.cancel().catch(() => undefined);
    if ('width' in canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
  }
}

/* ---------- MediaRecorder (real time) ---------- */

const sleepUntil = (when: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const ms = when - performance.now();
    if (ms <= 1 || signal?.aborted) resolve();
    else setTimeout(resolve, ms);
  });

async function encodeRecorder(
  plan: EncodePlan,
  src: FrameSource,
  renderer: FrameRenderer,
  opts: EncodeOptions,
): Promise<Blob> {
  const canvas = createFrameCanvas(src.width, src.height, true) as HTMLCanvasElement;
  const ctx = frameContext(canvas);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  let actx: AudioContext | null = null;
  let node: AudioBufferSourceNode | null = null;
  if (opts.audio && typeof AudioContext !== 'undefined') {
    actx = new AudioContext({ sampleRate: opts.audio.sampleRate });
    const dest = actx.createMediaStreamDestination();
    node = actx.createBufferSource();
    node.buffer = opts.audio;
    node.connect(dest);
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }
  const rec = new MediaRecorder(stream, {
    mimeType: plan.videoCodec,
    videoBitsPerSecond: videoBitrate(src.width, src.height, opts.fps, plan.container),
    audioBitsPerSecond: AUDIO_BITRATE,
  });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
  const total = frameCount(opts.durationMs, opts.fps);
  try {
    await renderer.draw(ctx, 0);
    await actx?.resume();
    rec.start(250);
    const t0 = performance.now();
    node?.start();
    for (let i = 0; i < total; i++) {
      throwIfAborted(opts.signal);
      if (i > 0) await renderer.draw(ctx, frameTime(i, opts.fps));
      await sleepUntil(t0 + frameTime(i, opts.fps), opts.signal);
      track?.requestFrame?.();
      opts.onProgress?.({ done: i + 1, total });
    }
    await sleepUntil(t0 + opts.durationMs, opts.signal);
    throwIfAborted(opts.signal);
  } finally {
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    node?.stop();
    await actx?.close().catch(() => undefined);
    stream.getTracks().forEach((t) => t.stop());
    canvas.width = 1;
    canvas.height = 1;
  }
  return new Blob(chunks, { type: plan.videoCodec.split(';')[0] });
}

export function encodeVideo(
  plan: EncodePlan,
  src: FrameSource,
  renderer: FrameRenderer,
  opts: EncodeOptions,
): Promise<Blob> {
  return plan.encoder === 'webcodecs'
    ? encodeWebCodecs(plan, src, renderer, opts)
    : encodeRecorder(plan, src, renderer, opts);
}
