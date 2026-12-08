/** "Before / after": two photos side by side (wide formats) or stacked (tall ones) with labels. */
import { t } from '@/i18n';
import { Builder, ROLE, solid, splitH, splitV } from '../builder';
import type { TemplateSpec } from '../types';

export const beforeAfterTemplate: TemplateSpec = {
  id: 'before-after',
  labelKey: 'templates.builtin.beforeAfter.name',
  descriptionKey: 'templates.builtin.beforeAfter.desc',
  slots: () => [
    { key: 'before', kind: 'photo', labelKey: 'templates.slots.before' },
    { key: 'after', kind: 'photo', labelKey: 'templates.slots.after' },
    { key: 'title', kind: 'text', labelKey: 'templates.slots.title', optional: true },
    { key: 'beforeLabel', kind: 'text', labelKey: 'templates.slots.beforeLabel' },
    { key: 'afterLabel', kind: 'text', labelKey: 'templates.slots.afterLabel' },
  ],
  defaults: () => ({
    title: t('templates.copy.beforeAfter.title'),
    beforeLabel: t('templates.copy.beforeAfter.before'),
    afterLabel: t('templates.copy.beforeAfter.after'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { safe, unit, orient } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(solid(th.bg));

    const footerH = Math.round(unit * 0.05);
    const gap = Math.round(unit * 0.035);
    let top = safe.y;
    const title = b.value('title', defaults);
    if (title !== null) {
      const h = Math.round(unit * (orient === 'landscape' ? 0.12 : 0.16));
      b.slotText(
        'title',
        defaults,
        { x: safe.x, y: top, width: safe.width, height: h },
        {
          role: ROLE.title,
          font: 'title',
          size: unit * 0.07,
          color: th.text,
          vAlign: 'middle',
        },
      );
      top += h + gap;
    }
    const area = { x: safe.x, y: top, width: safe.width, height: safe.y + safe.height - footerH - gap - top };
    const side = orient === 'landscape' || orient === 'square';
    const cellGap = Math.round(unit * 0.025);
    const [r1, r2] = side ? splitH(area, 0.5, cellGap) : splitV(area, 0.5, cellGap);
    const radius = Math.round(unit * 0.025);
    b.photo('before', r1, { radius });
    b.photo('after', r2, { radius });

    // Labels as pills in the top-left corner of each photo.
    const fs = Math.round(unit * 0.034);
    const lp = Math.round(unit * 0.03);
    const label = (key: 'beforeLabel' | 'afterLabel', r: typeof r1, accent: boolean) =>
      b.slotText(
        key,
        defaults,
        {
          x: r.x + lp + fs * 0.6,
          y: r.y + lp + fs * 0.4,
          width: r.width - lp * 2 - fs * 1.2,
          height: fs * 1.3,
        },
        {
          role: accent ? ROLE.onAccent : ROLE.body,
          font: 'body',
          size: fs,
          weight: 700,
          color: accent ? th.onAccent : th.text,
          autoFit: false,
          lineHeight: 1.3,
          pill: {
            enabled: true,
            color: accent ? th.accent : th.surface,
            paddingX: Math.round(fs * 0.6),
            paddingY: Math.round(fs * 0.3),
            radius: Math.round(fs * 0.8),
          },
        },
      );
    label('beforeLabel', r1, false);
    label('afterLabel', r2, true);

    // Arrow badge on the seam.
    const d = Math.round(unit * 0.1);
    const cx = side ? r1.x + r1.width + cellGap / 2 : r1.x + r1.width / 2;
    const cy = side ? r1.y + r1.height / 2 : r1.y + r1.height + cellGap / 2;
    b.ellipse(
      { x: cx - d / 2, y: cy - d / 2, width: d, height: d },
      { role: ROLE.accent, fill: solid(th.accent), name: t('templates.layers.accent') },
    );
    const ic = Math.round(d * 0.5);
    b.sticker(
      side ? 'arrow-right' : 'arrow-down',
      { x: cx - ic / 2, y: cy - ic / 2, width: ic, height: ic },
      th.onAccent,
      ROLE.onAccent,
      2.5,
    );

    b.footer(safe.y + safe.height - footerH, footerH);
    return { artboardIds: [b.artboardId] };
  },
};
