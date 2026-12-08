import { useEditor } from '@/core/store';

/** End a continuous gesture (slider drag, color drag) so the next change is a new undo step. */
export function sealHistory(): void {
  useEditor.getState().seal();
}
