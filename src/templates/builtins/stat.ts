/** "Stat card": one big number with a label and an optional source line. */
import { t } from '@/i18n';
import { Builder, ROLE, solid } from '../builder';
import type { TemplateSpec } from '../types';

export const statTemplate: TemplateSpec = {
  id: 'stat',
  labelKey: 'templates.builtin.stat.name',
  descriptionKey: 'templates.builtin.stat.desc',
  slots: () => [
    { key: 'number', kind: 'text', labelKey: 'templates.slots.number' },
    { key: 'label', kind: 'text', labelKey: 'templates.slots.statLabel', multiline: true },
    { key: 'caption', kind: 'text', labelKey: 'templates.slots.source', optional: true },
  ],
  defaults: () => ({
    number: t('templates.copy.stat.number'),
    label: t('templates.copy.stat.label'),
    caption: t('templates.copy.stat.caption'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { W, H, safe, unit, orient } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(solid(th.bg));

    // Decorative accent circles, partly off the artboard.
    const big = Math.round(unit * 0.95);
    b.ellipse(
      { x: W - big * 0.62, y: -big * 0.38, width: big, height: big },
      { role: ROLE.accent, fill: solid(th.accent), opacity: 0.14, name: t('templates.layers.decor') },
    );
    const small = Math.round(unit * 0.32);
    b.ellipse(
      { x: -small * 0.35, y: H - small * 0.7, width: small, height: small },
      { role: ROLE.accent2, fill: solid(th.accent2), opacity: 0.18, name: t('templates.layers.decor') },
    );

    const footerH = Math.round(unit * 0.05);
    const gap = Math.round(unit * 0.035);
    const area = { ...safe, height: safe.height - footerH - gap };
    const hasCaption = b.value('caption', defaults) !== null;
    const numberH = Math.round(area.height * (orient === 'landscape' ? 0.46 : 0.4));
    const labelH = Math.round(area.height * 0.26);
    const captionH = hasCaption ? Math.round(unit * 0.06) : 0;
    const blockH =
      numberH + gap + Math.round(unit * 0.012) + gap + labelH + (hasCaption ? gap + captionH : 0);
    let y = area.y + Math.max(0, (area.height - blockH) / 2);

    b.slotText(
      'number',
      defaults,
      { x: area.x, y, width: area.width, height: numberH },
      {
        role: ROLE.accentText,
        font: 'title',
        size: unit * 0.3,
        weight: 800,
        color: th.accent,
        lineHeight: 1,
        vAlign: 'bottom',
        letterSpacing: -unit * 0.004,
      },
    );
    y += numberH + gap;
    b.rect(
      { x: area.x, y, width: Math.round(unit * 0.14), height: Math.round(unit * 0.012) },
      { role: ROLE.accent, fill: solid(th.accent), radius: unit * 0.006, name: t('templates.layers.accent') },
    );
    y += Math.round(unit * 0.012) + gap;
    b.slotText(
      'label',
      defaults,
      { x: area.x, y, width: area.width * 0.92, height: labelH },
      {
        role: ROLE.title,
        font: 'title',
        size: unit * 0.06,
        weight: 700,
        color: th.text,
        lineHeight: 1.2,
      },
    );
    y += labelH + gap;
    if (hasCaption) {
      b.slotText(
        'caption',
        defaults,
        { x: area.x, y, width: area.width, height: captionH },
        {
          role: ROLE.muted,
          font: 'body',
          size: unit * 0.03,
          weight: 500,
          color: th.muted,
        },
      );
    }
    b.footer(safe.y + safe.height - footerH, footerH);
    return { artboardIds: [b.artboardId] };
  },
};
