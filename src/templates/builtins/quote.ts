/** "Quote card": big quotation mark, the quote, author with optional avatar, brand footer. */
import { t } from '@/i18n';
import { Builder, ROLE, solid } from '../builder';
import type { TemplateSpec } from '../types';

export const quoteTemplate: TemplateSpec = {
  id: 'quote',
  labelKey: 'templates.builtin.quote.name',
  descriptionKey: 'templates.builtin.quote.desc',
  slots: () => [
    { key: 'quote', kind: 'text', labelKey: 'templates.slots.quote', multiline: true },
    { key: 'author', kind: 'text', labelKey: 'templates.slots.author' },
    { key: 'role', kind: 'text', labelKey: 'templates.slots.authorRole', optional: true },
    { key: 'avatar', kind: 'photo', labelKey: 'templates.slots.avatar', optional: true },
  ],
  defaults: () => ({
    quote: t('templates.copy.quote.quote'),
    author: t('templates.copy.quote.author'),
    role: t('templates.copy.quote.role'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { safe, unit, orient } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(solid(th.bg));

    const markSize = Math.round(unit * (orient === 'landscape' ? 0.2 : 0.24));
    b.text({ x: safe.x - unit * 0.01, y: safe.y, width: markSize, height: markSize * 0.8 }, '“', {
      role: ROLE.accentText,
      font: 'title',
      size: markSize,
      weight: 800,
      color: th.accent,
      lineHeight: 1,
      autoFit: false,
      name: t('templates.layers.quoteMark'),
    });

    const footerH = Math.round(unit * 0.05);
    const authorH = Math.round(unit * 0.14);
    const gap = Math.round(unit * 0.05);
    const quoteTop = safe.y + markSize * 0.74;
    const authorY = safe.y + safe.height - footerH - gap - authorH;
    b.slotText(
      'quote',
      defaults,
      { x: safe.x, y: quoteTop, width: safe.width, height: Math.max(unit * 0.2, authorY - gap - quoteTop) },
      {
        role: ROLE.title,
        font: 'title',
        size: unit * (orient === 'landscape' ? 0.07 : 0.078),
        weight: 700,
        color: th.text,
        lineHeight: 1.22,
        vAlign: 'middle',
      },
    );

    // Author row: accent bar or avatar, name and role.
    let textX = safe.x;
    const hasAvatar = !!ctx.content.photos.avatar;
    if (hasAvatar) {
      b.photo('avatar', { x: safe.x, y: authorY, width: authorH, height: authorH }, { ellipse: true });
      textX += authorH + unit * 0.035;
    } else {
      b.rect(
        { x: safe.x, y: authorY + authorH * 0.12, width: Math.round(unit * 0.012), height: authorH * 0.76 },
        {
          role: ROLE.accent,
          fill: solid(th.accent),
          radius: unit * 0.006,
          name: t('templates.layers.accent'),
        },
      );
      textX += unit * 0.04;
    }
    const textW = safe.x + safe.width - textX;
    const hasRole = b.value('role', defaults) !== null;
    const nameH = hasRole ? authorH * 0.55 : authorH;
    b.slotText(
      'author',
      defaults,
      { x: textX, y: authorY, width: textW, height: nameH },
      {
        role: ROLE.body,
        font: 'body',
        size: unit * 0.045,
        weight: 700,
        color: th.text,
        vAlign: hasRole ? 'bottom' : 'middle',
      },
    );
    if (hasRole) {
      b.slotText(
        'role',
        defaults,
        { x: textX, y: authorY + nameH, width: textW, height: authorH - nameH },
        { role: ROLE.muted, font: 'body', size: unit * 0.034, weight: 500, color: th.muted },
      );
    }
    b.footer(safe.y + safe.height - footerH, footerH);
    return { artboardIds: [b.artboardId] };
  },
};
