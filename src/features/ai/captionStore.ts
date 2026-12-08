/** Caption assistant state, kept outside the dialog so results survive closing it (e.g. to open AI settings). */
import { create } from 'zustand';
import { getSettings } from '@/ai/keys';
import type { OutputLanguage, Platform } from '@/ai/types';
import type { PostDocument } from '@/core/types';

export type CaptionSource = 'selection' | 'active' | 'all';

export interface CaptionState {
  source: CaptionSource;
  sendImages: boolean;
  note: string;
  platform: Platform;
  language: OutputLanguage;
  titles: string[];
  post: string;
  hashtags: string;
  /** Document id the results belong to (reset when another project is open). */
  docId: string | null;
}

export const useCaption = create<CaptionState>(() => ({
  source: 'active',
  sendImages: true,
  note: '',
  platform: 'linkedin',
  language: getSettings().language,
  titles: [],
  post: '',
  hashtags: '',
  docId: null,
}));

/** Prefill from doc.caption when the dialog opens for a (new) document. */
export function syncCaptionWithDoc(doc: PostDocument): void {
  const s = useCaption.getState();
  if (s.docId === doc.id) return;
  const c = doc.caption;
  useCaption.setState({
    docId: doc.id,
    titles: [],
    note: '',
    post: c?.text ?? '',
    hashtags: c?.hashtags.join(' ') ?? '',
    platform: c?.platform ?? s.platform,
    language: c?.language ?? getSettings().language,
  });
}

/** "#a #b, c" -> ["#a", "#b", "#c"]. */
export function parseHashtagInput(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((w) => w.replace(/^#+/, '').trim())
    .filter(Boolean)
    .map((w) => `#${w}`);
}
