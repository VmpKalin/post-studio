/** Pure music envelope math (volume, fade in / out). Unit tested. */
import type { AudioTrack } from '@/core/types';

/** Gain (0..volume) of the track at time t (ms) of a video of length durationMs: linear fade in / out. */
export function gainAt(t: number, durationMs: number, track: Omit<AudioTrack, 'assetId'>): number {
  const v = Math.max(0, Math.min(1, track.volume));
  if (t < 0 || t > durationMs) return 0;
  const fin = track.fadeIn > 0 ? Math.min(1, t / track.fadeIn) : 1;
  const fout = track.fadeOut > 0 ? Math.min(1, (durationMs - t) / track.fadeOut) : 1;
  return v * Math.max(0, Math.min(fin, fout));
}

/** Gain automation points (ms, gain) of the envelope, for Web Audio linear ramps. */
export function envelopePoints(durationMs: number, track: Omit<AudioTrack, 'assetId'>): [number, number][] {
  const fin = Math.max(0, Math.min(track.fadeIn, durationMs));
  const fout = Math.max(0, Math.min(track.fadeOut, durationMs));
  const times = new Set<number>([0, durationMs]);
  if (fin > 0) times.add(fin);
  if (fout > 0) times.add(durationMs - fout);
  return [...times].sort((a, b) => a - b).map((t) => [t, gainAt(t, durationMs, track)]);
}
