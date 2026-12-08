/**
 * "YouTube thumbnail with cut-out and big text" (designed for 1280x720): bold outlined text on a brand
 * gradient and a photo of a person whose background is removed right after the build.
 */
import { t } from '@/i18n';
import { Builder, ROLE, linear, solid } from '../builder';
import type { TemplateSpec } from '../types';

export const youtubeTemplate: TemplateSpec = {
  id: 'youtube-thumb',
  labelKey: 'templates.builtin.youtube.name',
  descriptionKey: 'templates.builtin.youtube.desc',
  preferredFormat: 'yt-thumb',
  slots: () => [
    { key: 'photo', kind: 'photo', labelKey: 'templates.slots.person' },
    { key: 'title', kind: 'text', labelKey: 'templates.slots.bigText', multiline: true },
    { key: 'badge', kind: 'text', labelKey: 'templates.slots.badge', optional: true },
  ],
  defaults: () => ({
    title: t('templates.copy.youtube.title'),
    badge: t('templates.copy.youtube.badge'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { W, H, unit, orient, safe } = b.g;
    const th = ctx.theme;
    const defaults = this.defaults({});
    b.clear().background(linear(120, th.accent, th.accent2));

    // Soft light behind the person.
    const glow = Math.round(unit * 1.1);
    const wide = orient === 'landscape';
    b.ellipse(
      wide
        ? { x: W * 0.72 - glow / 2, y: H * 0.55 - glow / 2, width: glow, height: glow }
        : { x: W / 2 - glow / 2, y: H * 0.72 - glow / 2, width: glow, height: glow },
      { fill: solid('#ffffff'), opacity: 0.16, name: t('templates.layers.decor') },
    );

    // Person: right half on wide formats, lower part on tall ones; bottom edge on the artboard edge.
    const photoBox = wide
      ? {
          x: Math.round(W * 0.48),
          y: Math.round(H * 0.06),
          width: Math.round(W * 0.52),
          height: Math.round(H * 0.94),
        }
      : { x: 0, y: Math.round(H * 0.42), width: W, height: Math.round(H * 0.58) };
    const photo = b.photo('photo', photoBox, {});

    const outlineW = Math.max(2, Math.round(unit * 0.012));
    const textBox = wide
      ? { x: safe.x * 0.6, y: safe.y * 0.8, width: W * 0.55, height: H - safe.y * 1.6 }
      : { x: safe.x, y: safe.y, width: safe.width, height: H * 0.42 - safe.y };
    let textTop = textBox.y;
    if (b.value('badge', defaults) !== null) {
      const fs = Math.round(unit * 0.06);
      const padY = Math.round(fs * 0.25);
      b.slotText(
        'badge',
        defaults,
        { x: textBox.x + fs * 0.5, y: textTop + padY, width: textBox.width - fs, height: fs * 1.2 },
        {
          role: ROLE.onAccent,
          font: 'title',
          size: fs,
          weight: 800,
          color: '#ffffff',
          uppercase: true,
          autoFit: false,
          lineHeight: 1.2,
          pill: {
            enabled: true,
            color: '#e5322d',
            paddingX: Math.round(fs * 0.5),
            paddingY: padY,
            radius: Math.round(fs * 0.25),
          },
        },
      );
      textTop += fs * 1.2 + padY * 2 + unit * 0.03;
    }
    b.slotText(
      'title',
      defaults,
      { x: textBox.x, y: textTop, width: textBox.width, height: textBox.y + textBox.height - textTop },
      {
        role: 'tpl-thumb-title',
        font: 'title',
        size: unit * (wide ? 0.2 : 0.13),
        weight: 900,
        color: '#ffffff',
        uppercase: true,
        lineHeight: 1.02,
        vAlign: 'middle',
        outline: { enabled: true, color: '#111111', width: outlineW },
        shadow: {
          enabled: true,
          color: 'rgba(0,0,0,0.45)',
          blur: Math.round(unit * 0.03),
          offsetX: 0,
          offsetY: Math.round(unit * 0.012),
        },
      },
    );
    return { artboardIds: [b.artboardId], ...(photo.filled ? { cutoutLayerId: photo.id } : {}) };
  },
};
