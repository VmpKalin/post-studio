/** Video / GIF export orchestration: plan, prepare, encode, release. Loaded lazily by the export dialog. */
import { getArtboard } from '@/core/doc';
import type { Id, PostDocument } from '@/core/types';
import { exportFileName } from '@/export/sizing';
import { mixAudio } from '../audio';
import { carouselPlan, type CarouselOptions } from '../carousel';
import { timelineOf } from '../presets';
import { clampFps, GIF_MAX_MS, outputSize, type SizePresetId, type VideoFormat } from '../timing';
import { FrameRenderer, prepareFrames, type FrameSource } from './frames';
import { encodeGif } from './gif';
import { encodeVideo, planEncode, type EncodePlan, type Progress } from './video';

export interface VideoExportRequest {
  format: VideoFormat;
  size: SizePresetId;
  fit: 'contain' | 'cover';
  fps: number;
  /** All artboards in sequence with a slide transition. */
  carousel: boolean;
  carouselOptions: CarouselOptions;
  /** Mix the artboard's music track (MP4 / WebM only). */
  audio: boolean;
}

export interface VideoExportResult {
  blob: Blob;
  fileName: string;
  /** What was actually produced (may differ from the request on fallback). */
  container: 'mp4' | 'webm' | 'gif';
  encoder: 'webcodecs' | 'recorder' | 'gif';
  /** Music was requested but could not be encoded / decoded. */
  audioDropped: boolean;
}

export interface ResolvedExport {
  width: number;
  height: number;
  fps: number;
  durationMs: number;
  plan: EncodePlan | null;
}

/** Duration of the export: the artboard timeline, the whole carousel, GIF capped. */
export function exportDuration(
  doc: PostDocument,
  artboardId: Id,
  req: Pick<VideoExportRequest, 'carousel' | 'carouselOptions' | 'format'>,
): number {
  const d =
    req.carousel && doc.artboards.length > 1
      ? carouselPlan(doc, req.carouselOptions).total
      : timelineOf(getArtboard(doc, artboardId)).duration;
  return req.format === 'gif' ? Math.min(d, GIF_MAX_MS) : d;
}

export async function resolveExport(
  doc: PostDocument,
  artboardId: Id,
  req: VideoExportRequest,
): Promise<ResolvedExport> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  const { width, height } = outputSize(req.size, ab, req.format);
  const fps = clampFps(req.fps, req.format);
  const durationMs = exportDuration(doc, artboardId, req);
  const withAudio = req.audio && !!ab.timeline?.audio && req.format !== 'gif';
  const plan = req.format === 'gif' ? null : await planEncode(req.format, width, height, fps, withAudio);
  return { width, height, fps, durationMs, plan };
}

export async function exportVideo(
  doc: PostDocument,
  artboardId: Id,
  req: VideoExportRequest,
  opts: { onProgress?(p: Progress & { phase: 'prepare' | 'frames' }): void; signal?: AbortSignal } = {},
): Promise<VideoExportResult> {
  const ab = getArtboard(doc, artboardId);
  if (!ab) throw new Error(`Unknown artboard ${artboardId}`);
  const r = await resolveExport(doc, artboardId, req);
  if (req.format !== 'gif' && !r.plan) throw new Error('video-unsupported');
  opts.onProgress?.({ phase: 'prepare', done: 0, total: 1 });

  const carousel = req.carousel && doc.artboards.length > 1 ? carouselPlan(doc, req.carouselOptions) : null;
  const src: FrameSource = { doc, artboardId, carousel, width: r.width, height: r.height, fit: req.fit };

  const track = ab.timeline?.audio;
  let audio: AudioBuffer | null = null;
  let audioDropped = false;
  if (req.audio && track && req.format !== 'gif') {
    if (r.plan?.audioCodec) {
      try {
        audio = await mixAudio(track, r.durationMs);
      } catch {
        audio = null;
      }
    }
    audioDropped = !audio;
  }

  const release = await prepareFrames(src);
  try {
    const renderer = new FrameRenderer(src);
    const onProgress = (p: Progress) => opts.onProgress?.({ ...p, phase: 'frames' });
    const index = doc.artboards.findIndex((a) => a.id === artboardId);
    if (req.format === 'gif') {
      const blob = await encodeGif(src, renderer, {
        fps: r.fps,
        durationMs: r.durationMs,
        loop: timelineOf(ab).loop || !!carousel,
        onProgress,
        signal: opts.signal,
      });
      return {
        blob,
        fileName: exportFileName(doc.name, index, r, 'gif'),
        container: 'gif',
        encoder: 'gif',
        audioDropped: false,
      };
    }
    const plan = r.plan!;
    const blob = await encodeVideo(plan, src, renderer, {
      fps: r.fps,
      durationMs: r.durationMs,
      audio,
      onProgress,
      signal: opts.signal,
    });
    return {
      blob,
      fileName: exportFileName(doc.name, carousel ? 0 : index, r, plan.container),
      container: plan.container,
      encoder: plan.encoder,
      audioDropped,
    };
  } finally {
    release();
  }
}
