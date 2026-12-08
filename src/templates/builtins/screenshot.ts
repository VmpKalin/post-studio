/** "Screenshot with title": the brand frame style around a screenshot, title above, subtitle below. */
import {
  BODY_LINE_HEIGHT,
  DEFAULT_FRAME,
  FRAME_PRESETS,
  FRAME_ROLES,
  TITLE_LINE_HEIGHT,
  computeFrameLayout,
  frameBackground,
  frameShadow,
  type FrameSettings,
} from '@/features/frame/layout';
import { t } from '@/i18n';
import { readable, type BrandTheme } from '../brand';
import { Builder } from '../builder';
import type { TemplateSpec } from '../types';

/** Frame settings for the brand's default frame style. */
export function brandFrameSettings(theme: BrandTheme): FrameSettings {
  const preset = FRAME_PRESETS.find((p) => p.id === theme.frameStyle) ?? FRAME_PRESETS[0]!;
  const s: FrameSettings = { ...DEFAULT_FRAME, ...preset.patch, fontFamily: theme.fonts.title };
  if (theme.frameStyle === 'light') {
    s.color = theme.bg;
    s.textColor = theme.text;
  } else if (theme.frameStyle === 'dark') {
    s.color = theme.dark ? theme.bg : '#14161b';
    s.textColor = readable(theme.dark ? theme.text : '#f2f4f8', s.color, 4.5);
  } else if (theme.frameStyle === 'gradient') {
    s.gradientFrom = theme.accent;
    s.gradientTo = theme.accent2;
    s.textColor = theme.onAccent;
  }
  return s;
}

export const screenshotTemplate: TemplateSpec = {
  id: 'screenshot',
  labelKey: 'templates.builtin.screenshot.name',
  descriptionKey: 'templates.builtin.screenshot.desc',
  slots: () => [
    { key: 'photo', kind: 'photo', labelKey: 'templates.slots.screenshot' },
    { key: 'title', kind: 'text', labelKey: 'templates.slots.title', multiline: true },
    { key: 'subtitle', kind: 'text', labelKey: 'templates.slots.subtitle', multiline: true, optional: true },
  ],
  defaults: () => ({
    title: t('templates.copy.screenshot.title'),
    subtitle: t('templates.copy.screenshot.subtitle'),
  }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { W, unit, safe, pad } = b.g;
    const defaults = this.defaults({});
    const title = b.value('title', defaults) ?? '';
    const subtitle = b.value('subtitle', defaults) ?? '';
    const photo = ctx.content.photos.photo;
    const settings: FrameSettings = {
      ...brandFrameSettings(ctx.theme),
      title,
      subtitle,
      showHandle: !!ctx.theme.handle,
      handleCorner: 'br',
      align: 'left',
    };
    // 9:16: lay the frame out inside the safe band, not over the platform UI.
    const top = safe.y - pad;
    const layout = computeFrameLayout({
      width: W,
      height: safe.height + pad * 2,
      settings,
      image: photo ? { width: photo.width, height: photo.height } : { width: 16, height: 10 },
    });
    const shift = <R extends { y: number }>(r: R): R => ({ ...r, y: r.y + top });
    b.clear().background(
      frameBackground(
        settings.background === 'blur' && !photo ? { ...settings, background: 'solid' } : settings,
        photo?.id ?? null,
        unit,
      ),
    );
    const img = b.photo('photo', shift(layout.image ?? layout.imageArea), {
      radius: Math.round((settings.radius / 100) * unit),
      shadow: frameShadow(settings.shadowStrength, unit, settings.shadow),
    });
    const imgLayer = b.d.layers[img.id]!;
    if (img.filled) imgLayer.role = FRAME_ROLES.image;
    if (layout.title) {
      b.text(
        shift(layout.title),
        title,
        {
          role: FRAME_ROLES.title,
          font: 'title',
          size: layout.title.fontSize,
          weight: 800,
          color: settings.textColor,
          align: settings.align,
          lineHeight: TITLE_LINE_HEIGHT,
        },
        'title',
      );
    }
    if (layout.subtitle) {
      b.text(
        shift(layout.subtitle),
        subtitle,
        {
          role: FRAME_ROLES.subtitle,
          font: 'body',
          size: layout.subtitle.fontSize,
          weight: 500,
          color: settings.textColor,
          align: settings.align,
          lineHeight: BODY_LINE_HEIGHT,
        },
        'subtitle',
      );
    }
    if (layout.handle) {
      const h = shift(layout.handle);
      b.handle(h, {
        role: FRAME_ROLES.handle,
        size: layout.handle.fontSize,
        align: layout.handle.align,
        color: settings.textColor,
      });
      b.logo({ x: h.x, y: h.y - h.height * 0.2, width: h.width * 0.3, height: h.height * 1.4 }, 'left');
    } else {
      b.logo({ x: safe.x, y: safe.y + safe.height - unit * 0.05, width: W * 0.2, height: unit * 0.05 });
    }
    return { artboardIds: [b.artboardId] };
  },
};
