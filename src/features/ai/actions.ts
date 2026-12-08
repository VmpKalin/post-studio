/** Document changes made by the AI features. Each is one undo step. */
import type { Draft } from 'immer';
import { stripEmoji } from '@/ai/emoji';
import { createTextLayer, getArtboard } from '@/core/doc';
import { addLayer, updateLayer } from '@/core/ops';
import { activeArtboard, editor } from '@/core/store';
import type { Artboard, Id, PostCaption, PostDocument, TextLayer } from '@/core/types';
import { parseColor, readableOn } from '@/smart/color';
import { t } from '@/i18n';

export const AI_TITLE_ROLE = 'ai-title';
export const AI_HANDLE_ROLE = 'ai-handle';

/** Text color that reads well on the artboard background (solid fills; dark text otherwise). */
export function textColorFor(ab: Artboard): string {
  const bg = ab.background;
  if (bg.type === 'solid') {
    const rgb = parseColor(bg.color);
    if (rgb) return readableOn(rgb);
  }
  if ((bg.type === 'linear' || bg.type === 'radial') && bg.stops.length) {
    const rgb = parseColor(bg.stops[0]!.color);
    if (rgb) return readableOn(rgb);
  }
  return bg.type === 'image-blur' ? '#ffffff' : '#111111';
}

/** A title text layer sized for the top of an artboard. */
export function newTitleLayer(ab: Artboard, text: string, patch: Partial<TextLayer> = {}): TextLayer {
  const unit = Math.min(ab.width, ab.height);
  const pad = Math.round(unit * 0.06);
  return createTextLayer(
    ab.id,
    { x: pad, y: pad, width: ab.width - pad * 2, height: Math.round(ab.height * 0.18) },
    text,
    {
      name: t('ai.layerNames.title'),
      role: AI_TITLE_ROLE,
      fontSize: Math.round(unit * 0.07),
      fontWeight: 800,
      lineHeight: 1.15,
      autoFit: true,
      color: textColorFor(ab),
      ...patch,
    },
  );
}

/** Put a title into a text layer (replacing its text) or create a new title layer on the active artboard. */
export function applyTitle(text: string, targetId: Id | null): Id | null {
  const clean = stripEmoji(text).trim();
  if (!clean) return null;
  const s = editor();
  const target = targetId ? s.doc.layers[targetId] : undefined;
  if (target && target.type === 'text') {
    s.apply(t('ai.cmd.applyTitle'), (d) => updateLayer<TextLayer>(d, target.id, { text: clean }));
    return target.id;
  }
  const ab = activeArtboard();
  const layer = newTitleLayer(ab, clean);
  s.apply(t('ai.cmd.addTitle'), (d) => addLayer(d, layer));
  editor().select([layer.id]);
  return layer.id;
}

export function saveCaption(caption: PostCaption): void {
  const clean: PostCaption = {
    ...caption,
    text: stripEmoji(caption.text).trim(),
    hashtags: caption.hashtags.map((h) => stripEmoji(h).trim()).filter(Boolean),
  };
  editor().apply(t('ai.cmd.saveCaption'), (d) => {
    d.caption = clean as Draft<PostCaption>;
  });
}

/** Set alt texts of several artboards as one undo step. Empty string removes the alt text. */
export function setAltTexts(map: Record<Id, string>, mergeKey?: string): void {
  editor().apply(
    t('ai.cmd.altText'),
    (d) => {
      for (const [id, text] of Object.entries(map)) {
        const ab = getArtboard(d as PostDocument, id) as Draft<Artboard> | undefined;
        if (!ab) continue;
        const v = stripEmoji(text).replace(/\s+/g, ' ').trim();
        if (v) ab.altText = v;
        else delete ab.altText;
      }
    },
    mergeKey ? { mergeKey } : undefined,
  );
}
