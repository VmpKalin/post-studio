/** "Event photo collage": event name and date on top, a smart collage of up to 6 photos, brand footer. */
import { suggestLayouts } from '@/collage';
import { COLLAGE_ROLE } from '@/collage/apply';
import { t } from '@/i18n';
import type { PhotoInfo } from '@/plugins/registry';
import { Builder, ROLE, solid, splitV } from '../builder';
import type { SlotSpec, TemplateSpec } from '../types';

export const COLLAGE_MAX_PHOTOS = 6;
/** Aspect ratios of the placeholder cells when no photos were given. */
const PLACEHOLDER_ASPECTS = [1.5, 0.75, 1.33, 1];
const GENERATORS = ['grid', 'justified', 'hero', 'mosaic', 'masonry'];

export const collageTemplate: TemplateSpec = {
  id: 'event-collage',
  labelKey: 'templates.builtin.collage.name',
  descriptionKey: 'templates.builtin.collage.desc',
  slots: () => [
    { key: 'title', kind: 'text', labelKey: 'templates.slots.eventName', multiline: true },
    { key: 'subtitle', kind: 'text', labelKey: 'templates.slots.dateLine', optional: true },
    ...Array.from({ length: COLLAGE_MAX_PHOTOS }, (_, i): SlotSpec => ({
      key: `photo${i + 1}`,
      kind: 'photo',
      label: t('templates.slots.photoN', { n: i + 1 }),
      optional: i > 0,
    })),
  ],
  defaults: () => ({
    title: t('templates.copy.collage.title'),
    subtitle: t('templates.copy.collage.subtitle'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { safe, unit, orient } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(solid(th.bg));

    const footerH = Math.round(unit * 0.05);
    const gap = Math.round(unit * 0.03);
    const body = { ...safe, height: safe.height - footerH - gap };
    const headRatio = orient === 'landscape' ? 0.22 : orient === 'tall' ? 0.16 : 0.2;
    const [head, grid] = splitV(body, headRatio, gap);

    const hasSub = b.value('subtitle', defaults) !== null;
    const [titleBox, subBox] = hasSub ? splitV(head, 0.68, Math.round(unit * 0.01)) : [head, null];
    b.slotText('title', defaults, titleBox, {
      role: ROLE.title,
      font: 'title',
      size: unit * 0.085,
      color: th.text,
      vAlign: 'bottom',
    });
    if (subBox) {
      b.slotText('subtitle', defaults, subBox, {
        role: ROLE.accentText,
        font: 'body',
        size: unit * 0.04,
        weight: 600,
        color: th.accent,
      });
    }

    // Filled photo slots, or placeholders for the gallery preview.
    const keys = Array.from({ length: COLLAGE_MAX_PHOTOS }, (_, i) => `photo${i + 1}`);
    const filled = keys.filter((k) => ctx.content.photos[k]);
    const used = filled.length ? filled : keys.slice(0, PLACEHOLDER_ASPECTS.length);
    const photos: PhotoInfo[] = used.map((k, i) => {
      const m = ctx.content.photos[k];
      return m
        ? { assetId: m.id, width: m.width, height: m.height }
        : { assetId: k, width: PLACEHOLDER_ASPECTS[i]! * 1000, height: 1000 };
    });
    const cellGap = Math.round(unit * 0.018);
    const cand =
      photos.length >= 2
        ? suggestLayouts(
            { photos, width: grid.width, height: grid.height, gap: cellGap, padding: 0, seed: 11 },
            1,
            GENERATORS,
          )[0]
        : undefined;
    const cells = cand?.cells ?? [{ photo: 0, rect: { x: 0, y: 0, width: grid.width, height: grid.height } }];
    for (const cell of cells) {
      const key = used[cell.photo];
      if (!key) continue;
      const r = cell.rect;
      const res = b.photo(
        key,
        { x: grid.x + r.x, y: grid.y + r.y, width: r.width, height: r.height },
        { radius: Math.round(unit * 0.018) },
      );
      // Real photos can be re-arranged later with the collage panel.
      if (res.filled) b.d.layers[res.id]!.role = COLLAGE_ROLE;
    }
    b.footer(safe.y + safe.height - footerH, footerH);
    return { artboardIds: [b.artboardId] };
  },
};
