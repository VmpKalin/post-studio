/**
 * "Carousel: tips 1 to N": a cover, N tip slides and a closing slide with the handle, all on new
 * artboards after the target one and in one consistent style.
 */
import { createArtboard, getArtboard } from '@/core/doc';
import { addArtboard } from '@/core/ops';
import type { Id, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import { Builder, ROLE, solid } from '../builder';
import type { BuildContext, OptionValue, SlotSpec, TemplateSpec } from '../types';

export const CAROUSEL_MIN = 2;
export const CAROUSEL_MAX = 10;

const count = (o: Record<string, OptionValue>) =>
  Math.min(CAROUSEL_MAX, Math.max(CAROUSEL_MIN, Math.round(Number(o.count ?? 5)) || 5));

const pad2 = (n: number) => String(n).padStart(2, '0');

export const carouselTemplate: TemplateSpec = {
  id: 'carousel-tips',
  labelKey: 'templates.builtin.carousel.name',
  descriptionKey: 'templates.builtin.carousel.desc',
  options: [
    {
      key: 'count',
      labelKey: 'templates.options.tipCount',
      type: 'number',
      default: 5,
      min: CAROUSEL_MIN,
      max: CAROUSEL_MAX,
    },
  ],
  slots(o) {
    const n = count(o);
    const tips: SlotSpec[] = [];
    for (let i = 1; i <= n; i++) {
      tips.push({ key: `tip${i}Title`, kind: 'text', label: t('templates.slots.tipTitle', { n: i }) });
      tips.push({
        key: `tip${i}Body`,
        kind: 'text',
        label: t('templates.slots.tipBody', { n: i }),
        multiline: true,
        optional: true,
      });
    }
    return [
      { key: 'title', kind: 'text', labelKey: 'templates.slots.coverTitle', multiline: true },
      { key: 'subtitle', kind: 'text', labelKey: 'templates.slots.subtitle', optional: true },
      ...tips,
      { key: 'cta', kind: 'text', labelKey: 'templates.slots.cta', multiline: true },
    ];
  },
  defaults(o) {
    const n = count(o);
    const out: Record<string, string> = {
      title: t('templates.copy.carousel.title', { count: n }),
      subtitle: t('templates.copy.carousel.subtitle'),
      cta: t('templates.copy.carousel.cta'),
    };
    for (let i = 1; i <= n; i++) {
      out[`tip${i}Title`] = t('templates.copy.carousel.tipTitle', { n: i });
      out[`tip${i}Body`] = t('templates.copy.carousel.tipBody');
    }
    return out;
  },
  build(ctx) {
    const n = count(ctx.content.options);
    const slots = this.slots(ctx.content.options);
    const defaults = this.defaults(ctx.content.options);
    const total = n + 2;
    const ids = [ctx.artboardId, ...addSlides(ctx, total - 1)];
    const th = ctx.theme;

    ids.forEach((abId, index) => {
      const b = new Builder(ctx, slots, abId);
      const { safe, unit, W } = b.g;
      b.clear().background(solid(th.bg));
      const footerH = Math.round(unit * 0.05);
      const footerY = safe.y + safe.height - footerH;
      const gap = Math.round(unit * 0.04);
      const fsSmall = Math.round(unit * 0.03);

      // Consistent progress bar on every slide.
      const barH = Math.max(2, Math.round(unit * 0.008));
      b.rect(
        { x: safe.x, y: safe.y, width: safe.width, height: barH },
        {
          role: ROLE.surface,
          fill: solid(th.surface),
          radius: barH / 2,
          name: t('templates.layers.progress'),
        },
      );
      b.rect(
        { x: safe.x, y: safe.y, width: Math.round((safe.width * (index + 1)) / total), height: barH },
        {
          role: ROLE.accent,
          fill: solid(th.accent),
          radius: barH / 2,
          name: t('templates.layers.progress'),
        },
      );
      const top = safe.y + barH + gap;
      const area = { x: safe.x, y: top, width: safe.width, height: footerY - gap - top };

      if (index === 0) {
        const kicker = t('templates.copy.carousel.kicker', { count: n });
        b.text({ x: area.x, y: area.y, width: area.width, height: fsSmall * 1.4 }, kicker, {
          role: ROLE.accentText,
          font: 'body',
          size: fsSmall,
          weight: 700,
          color: th.accent,
          uppercase: true,
          letterSpacing: fsSmall * 0.08,
          autoFit: false,
        });
        const hasSub = b.value('subtitle', defaults) !== null;
        const subH = hasSub ? Math.round(area.height * 0.22) : 0;
        const titleY = area.y + fsSmall * 1.4 + gap;
        const titleH = area.y + area.height - titleY - (hasSub ? subH + gap : 0);
        b.slotText(
          'title',
          defaults,
          { x: area.x, y: titleY, width: area.width, height: titleH },
          {
            role: ROLE.title,
            font: 'title',
            size: unit * 0.11,
            color: th.text,
            vAlign: 'middle',
          },
        );
        if (hasSub) {
          b.slotText(
            'subtitle',
            defaults,
            { x: area.x, y: titleY + titleH + gap, width: area.width * 0.85, height: subH },
            {
              role: ROLE.muted,
              font: 'body',
              size: unit * 0.042,
              weight: 500,
              color: th.muted,
            },
          );
        }
      } else if (index <= n) {
        const numH = Math.round(unit * 0.2);
        b.text({ x: area.x, y: area.y, width: area.width, height: numH }, pad2(index), {
          role: ROLE.accentText,
          font: 'title',
          size: unit * 0.18,
          weight: 800,
          color: th.accent,
          lineHeight: 1,
          autoFit: false,
          name: t('templates.layers.number'),
        });
        const hasBody = b.value(`tip${index}Body`, defaults) !== null;
        const restY = area.y + numH + gap;
        const restH = area.y + area.height - restY;
        const titleH = hasBody ? Math.round(restH * 0.42) : restH;
        b.slotText(
          `tip${index}Title`,
          defaults,
          { x: area.x, y: restY, width: area.width, height: titleH },
          {
            role: ROLE.title,
            font: 'title',
            size: unit * 0.075,
            color: th.text,
            vAlign: hasBody ? 'bottom' : 'top',
          },
        );
        if (hasBody) {
          b.slotText(
            `tip${index}Body`,
            defaults,
            { x: area.x, y: restY + titleH + gap, width: area.width, height: restH - titleH - gap },
            {
              role: ROLE.muted,
              font: 'body',
              size: unit * 0.045,
              weight: 500,
              color: th.muted,
              lineHeight: 1.4,
            },
          );
        }
      } else {
        const ctaH = Math.round(area.height * 0.5);
        b.slotText(
          'cta',
          defaults,
          { x: area.x, y: area.y + area.height * 0.12, width: area.width, height: ctaH },
          {
            role: ROLE.title,
            font: 'title',
            size: unit * 0.095,
            color: th.text,
            align: 'center',
            vAlign: 'bottom',
          },
        );
        const hY = area.y + area.height * 0.12 + ctaH + gap;
        b.handle(
          { x: area.x, y: hY, width: area.width, height: unit * 0.09 },
          {
            font: 'title',
            size: unit * 0.065,
            weight: 800,
            color: th.accent,
            align: 'center',
            autoFit: true,
          },
        );
        b.logo({ x: area.x, y: hY + unit * 0.09 + gap, width: area.width, height: unit * 0.12 }, 'center');
      }

      // Footer: handle on the left, page number and a swipe arrow on the right.
      if (index <= n) {
        b.handle(
          {
            x: safe.x,
            y: footerY + (footerH - fsSmall * 1.3) / 2,
            width: safe.width * 0.6,
            height: fsSmall * 1.3,
          },
          { size: fsSmall },
        );
        const arrow = Math.round(footerH * 0.9);
        b.text(
          {
            x: safe.x + safe.width - arrow * 1.4 - unit * 0.2,
            y: footerY + (footerH - fsSmall * 1.3) / 2,
            width: unit * 0.2,
            height: fsSmall * 1.3,
          },
          `${index + 1} / ${total}`,
          {
            role: ROLE.muted,
            font: 'body',
            size: fsSmall,
            weight: 600,
            color: th.muted,
            align: 'right',
            autoFit: false,
            name: t('templates.layers.page'),
          },
        );
        b.sticker(
          'arrow-right',
          { x: W - safe.x - arrow, y: footerY + (footerH - arrow) / 2, width: arrow, height: arrow },
          th.accent,
          ROLE.accent,
          2.4,
        );
      }
    });
    return { artboardIds: ids };
  },
};

/** Add `count` artboards with the target's size right after it. */
function addSlides(ctx: BuildContext, count: number): Id[] {
  const d = ctx.d;
  const src = getArtboard(d as PostDocument, ctx.artboardId)!;
  const at = d.artboards.findIndex((a) => a.id === ctx.artboardId);
  const ids: Id[] = [];
  for (let i = 0; i < count; i++) {
    const ab = createArtboard(src.formatId, t('templates.copy.carousel.slideName', { n: i + 2 }), {
      width: src.width,
      height: src.height,
    });
    addArtboard(d, ab, at + 1 + i);
    ids.push(ab.id);
  }
  return ids;
}
