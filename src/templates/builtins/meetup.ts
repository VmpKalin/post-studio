/** "Meetup announcement": kicker, event title, date and place rows, optional photo, brand footer. */
import { t } from '@/i18n';
import { Builder, ROLE, solid, splitH, splitV } from '../builder';
import type { TemplateSpec } from '../types';

export const meetupTemplate: TemplateSpec = {
  id: 'meetup',
  labelKey: 'templates.builtin.meetup.name',
  descriptionKey: 'templates.builtin.meetup.desc',
  slots: () => [
    { key: 'title', kind: 'text', labelKey: 'templates.slots.eventName', multiline: true },
    { key: 'date', kind: 'text', labelKey: 'templates.slots.date' },
    { key: 'place', kind: 'text', labelKey: 'templates.slots.place' },
    { key: 'kicker', kind: 'text', labelKey: 'templates.slots.kicker', optional: true },
    {
      key: 'description',
      kind: 'text',
      labelKey: 'templates.slots.description',
      multiline: true,
      optional: true,
    },
    { key: 'photo', kind: 'photo', labelKey: 'templates.slots.eventPhoto', optional: true },
  ],
  defaults: () => ({
    title: t('templates.copy.meetup.title'),
    date: t('templates.copy.meetup.date'),
    place: t('templates.copy.meetup.place'),
    kicker: t('templates.copy.meetup.kicker'),
    description: t('templates.copy.meetup.description'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { safe, unit, orient } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(solid(th.bg));

    const footerH = Math.round(unit * 0.05);
    const gap = Math.round(unit * 0.035);
    let area = { ...safe, height: safe.height - footerH - gap };

    // Optional photo: right column on wide formats, top band otherwise.
    if (ctx.content.photos.photo) {
      const radius = Math.round(unit * 0.03);
      if (orient === 'landscape') {
        const [textCol, photoCol] = splitH(area, 0.56, gap);
        b.photo('photo', photoCol, { radius });
        area = textCol;
      } else {
        const [photoBand, rest] = splitV(area, orient === 'tall' ? 0.36 : 0.4, gap);
        b.photo('photo', photoBand, { radius });
        area = rest;
      }
    }

    const fsKicker = Math.round(unit * 0.03);
    let y = area.y;
    if (b.value('kicker', defaults) !== null) {
      const padY = Math.round(fsKicker * 0.45);
      b.slotText(
        'kicker',
        defaults,
        {
          x: area.x + fsKicker * 0.8,
          y: y + padY,
          width: area.width - fsKicker * 1.6,
          height: fsKicker * 1.3,
        },
        {
          role: ROLE.onAccent,
          font: 'body',
          size: fsKicker,
          weight: 700,
          color: th.onAccent,
          uppercase: true,
          letterSpacing: fsKicker * 0.08,
          autoFit: false,
          lineHeight: 1.3,
          pill: {
            enabled: true,
            color: th.accent,
            paddingX: Math.round(fsKicker * 0.8),
            paddingY: padY,
            radius: fsKicker,
          },
        },
      );
      y += fsKicker * 1.3 + padY * 2 + gap;
    }

    const rowH = Math.round(unit * 0.065);
    const hasDesc = b.value('description', defaults) !== null;
    const descH = hasDesc ? Math.round(unit * 0.13) : 0;
    const rowsH = rowH * 2 + Math.round(gap * 0.5) + (hasDesc ? gap + descH : 0);
    const titleH = Math.max(unit * 0.15, area.y + area.height - y - rowsH - gap);
    b.slotText(
      'title',
      defaults,
      { x: area.x, y, width: area.width, height: titleH },
      {
        role: ROLE.title,
        font: 'title',
        size: unit * (orient === 'landscape' ? 0.08 : 0.095),
        color: th.text,
        vAlign: 'bottom',
      },
    );
    y += titleH + gap;

    const icon = Math.round(rowH * 0.62);
    const row = (key: 'date' | 'place', iconId: string) => {
      b.sticker(
        iconId,
        { x: area.x, y: y + (rowH - icon) / 2, width: icon, height: icon },
        th.accent,
        ROLE.accent,
        2.2,
      );
      b.slotText(
        key,
        defaults,
        { x: area.x + icon * 1.6, y, width: area.width - icon * 1.6, height: rowH },
        {
          role: ROLE.body,
          font: 'body',
          size: unit * 0.042,
          weight: 600,
          color: th.text,
          vAlign: 'middle',
        },
      );
      y += rowH + Math.round(gap * 0.5);
    };
    row('date', 'calendar');
    row('place', 'map-pin');
    if (hasDesc) {
      y += gap - Math.round(gap * 0.5);
      b.slotText(
        'description',
        defaults,
        { x: area.x, y, width: area.width, height: descH },
        {
          role: ROLE.muted,
          font: 'body',
          size: unit * 0.032,
          weight: 500,
          color: th.muted,
        },
      );
    }
    b.footer(safe.y + safe.height - footerH, footerH);
    return { artboardIds: [b.artboardId] };
  },
};
