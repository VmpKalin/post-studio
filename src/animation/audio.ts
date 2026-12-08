/**
 * Background music. The user's audio file is stored as a regular project asset (Blob in the runtime
 * registry and in the IndexedDB `assets` store, meta in doc.assets with width = height = 0), so it is
 * saved, restored and packed into .poststudio files like images. Mixing happens at export time:
 * decode with Web Audio, apply volume and fade envelope, render offline to an AudioBuffer.
 */
import { getAssetBlob, registerAsset } from '@/core/assets';
import { newId } from '@/core/ids';
import type { AssetMeta, AudioTrack } from '@/core/types';
import { writeAsset } from '@/persistence/repo';
import { currentProjectId, isPersistenceAvailable, reportStorageError } from '@/persistence/session';
import { envelopePoints } from './envelope';

export const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
export const AUDIO_SAMPLE_RATE = 48_000;

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;

export function looksLikeAudioFile(f: { name: string; type: string }): boolean {
  return f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
}

function mimeFor(f: { name: string; type: string }): string {
  if (f.type.startsWith('audio/')) return f.type;
  const ext = AUDIO_EXT.exec(f.name)?.[1]?.toLowerCase();
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'm4a':
    case 'aac':
      return 'audio/mp4';
    case 'wav':
      return 'audio/wav';
    case 'flac':
      return 'audio/flac';
    case 'webm':
      return 'audio/webm';
    default:
      return 'audio/ogg';
  }
}

export const DEFAULT_AUDIO: Omit<AudioTrack, 'assetId'> = {
  volume: 0.8,
  fadeIn: 500,
  fadeOut: 1000,
  offset: 0,
};

export type AudioErrorCode = 'not-audio' | 'too-large' | 'decode-failed';

export class AudioImportError extends Error {
  readonly code: AudioErrorCode;
  constructor(code: AudioErrorCode) {
    super(code);
    this.name = 'AudioImportError';
    this.code = code;
  }
}

/** Decode once to validate the file and learn its length (seconds). */
async function probeDuration(blob: Blob): Promise<number> {
  const Ctx = globalThis.OfflineAudioContext;
  if (!Ctx) return 0;
  const ctx = new Ctx(1, 1, AUDIO_SAMPLE_RATE);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  return buf.duration;
}

/** Validate, register and persist an audio file as a project asset. */
export async function importAudio(file: File): Promise<{ meta: AssetMeta; duration: number }> {
  if (!looksLikeAudioFile(file)) throw new AudioImportError('not-audio');
  if (file.size > MAX_AUDIO_BYTES) throw new AudioImportError('too-large');
  let duration: number;
  try {
    duration = await probeDuration(file);
  } catch {
    throw new AudioImportError('decode-failed');
  }
  const mime = mimeFor(file);
  const meta: AssetMeta = {
    id: newId('a'),
    name: file.name.replace(/\.[^.]+$/, '') || file.name,
    mime,
    width: 0,
    height: 0,
    bytes: file.size,
  };
  const blob = file.type === mime ? file : new Blob([file], { type: mime });
  registerAsset(meta, blob);
  if (isPersistenceAvailable()) {
    try {
      await writeAsset(currentProjectId(), meta, blob);
    } catch (err) {
      reportStorageError(err);
    }
  }
  return { meta, duration };
}

/** Decode the track's asset and mix it into a stereo AudioBuffer of exactly durationMs. Null when unavailable. */
export async function mixAudio(track: AudioTrack, durationMs: number): Promise<AudioBuffer | null> {
  const blob = getAssetBlob(track.assetId);
  const Ctx = globalThis.OfflineAudioContext;
  if (!blob || !Ctx || durationMs <= 0) return null;
  const length = Math.max(1, Math.ceil((durationMs / 1000) * AUDIO_SAMPLE_RATE));
  const ctx = new Ctx(2, length, AUDIO_SAMPLE_RATE);
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const src = ctx.createBufferSource();
  src.buffer = decoded;
  const gain = ctx.createGain();
  const pts = envelopePoints(durationMs, track);
  gain.gain.setValueAtTime(pts[0]![1], 0);
  for (const [t, g] of pts.slice(1)) gain.gain.linearRampToValueAtTime(g, t / 1000);
  src.connect(gain).connect(ctx.destination);
  const offset = Math.max(0, Math.min(decoded.duration, track.offset / 1000));
  src.start(0, offset);
  return ctx.startRendering();
}
