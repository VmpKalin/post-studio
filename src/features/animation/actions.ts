/** Light entry actions (menu, shortcuts, dock). Heavy code (playback, timeline, export) loads on demand. */
import { editor } from '@/core/store';
import { animUi, setAnimUi } from '@/animation/state';

export const VIDEO_EXPORT_DIALOG = 'video-export';

export const loadPlayback = () => import('@/animation/playback');

export function setTimelineOpen(open: boolean): void {
  if (animUi().open === open) return;
  setAnimUi({ open, selectedKey: open ? animUi().selectedKey : null });
  if (!open) void loadPlayback().then((m) => m.stopPreview());
}

export function toggleTimeline(): void {
  setTimelineOpen(!animUi().open);
}

/** Play / pause the preview; opens the timeline so the playhead and the stop button are visible. */
export function togglePlayback(): void {
  if (!animUi().open) setAnimUi({ open: true });
  void loadPlayback().then((m) => m.togglePlay());
}

export function openVideoExport(): void {
  void loadPlayback().then((m) => m.stopPreview());
  editor().setUi({ dialog: VIDEO_EXPORT_DIALOG });
}
