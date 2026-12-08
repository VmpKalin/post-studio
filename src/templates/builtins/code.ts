/**
 * "Code snippet card": a window with title bar dots, file name, optional line numbers and syntax
 * highlighted code (TextLayer.spans), on a brand gradient. The code stays an editable text layer.
 */
import { t } from '@/i18n';
import { readable } from '../brand';
import { Builder, ROLE, linear, softShadow, solid } from '../builder';
import { CODE_THEMES, detectLanguage, highlightSpans, type CodeThemeId } from '../code/highlight';
import { LANGUAGES, languageInfo, type LanguageId } from '../code/languages';
import type { OptionValue, TemplateSpec } from '../types';

/** Average advance of a monospace glyph in em (JetBrains Mono: 600 / 1000). */
const MONO_ADVANCE = 0.6;
export const CODE_LINE_HEIGHT = 1.5;

/** Tabs to spaces, no trailing spaces, no leading / trailing blank lines, common indentation removed. */
export function normalizeCode(code: string): string {
  let lines = code
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '  ')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const indents = lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length);
  const common = indents.length ? Math.min(...indents) : 0;
  if (common) lines = lines.map((l) => l.slice(common));
  return lines.join('\n');
}

export function resolveLanguage(code: string, option: OptionValue | undefined): LanguageId {
  return option && option !== 'auto' && LANGUAGES.some((l) => l.id === option)
    ? (option as LanguageId)
    : detectLanguage(code);
}

const SAMPLE = (comment: string) => `// ${comment}
export function debounce<T extends unknown[]>(
  fn: (...args: T) => void,
  ms = 300,
) {
  let timer: ReturnType<typeof setTimeout>;
  return (...args: T) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}`;

export const codeTemplate: TemplateSpec = {
  id: 'code',
  labelKey: 'templates.builtin.code.name',
  descriptionKey: 'templates.builtin.code.desc',
  options: [
    {
      key: 'language',
      labelKey: 'templates.options.language',
      type: 'select',
      default: 'auto',
      choices: [
        { value: 'auto', labelKey: 'templates.options.auto' },
        ...LANGUAGES.map((l) => ({ value: l.id, label: l.label })),
      ],
    },
    {
      key: 'codeTheme',
      labelKey: 'templates.options.codeTheme',
      type: 'select',
      default: 'auto',
      choices: [
        { value: 'auto', labelKey: 'templates.options.auto' },
        { value: 'light', labelKey: 'templates.options.light' },
        { value: 'dark', labelKey: 'templates.options.dark' },
      ],
    },
    { key: 'lineNumbers', labelKey: 'templates.options.lineNumbers', type: 'toggle', default: true },
  ],
  slots: () => [
    { key: 'code', kind: 'text', labelKey: 'templates.slots.code', multiline: true, code: true },
    { key: 'title', kind: 'text', labelKey: 'templates.slots.title', optional: true },
  ],
  defaults: () => ({ code: SAMPLE(t('templates.copy.code.comment')), title: t('templates.copy.code.title') }),
  build(ctx) {
    const b = new Builder(ctx, this.slots({}));
    const { safe, unit } = b.g;
    const th = ctx.theme;
    const opts = ctx.content.options;
    const defaults = this.defaults({});
    const code = normalizeCode(b.value('code', defaults) ?? '') || ' ';
    const lang = resolveLanguage(code, opts.language);
    const themeId: CodeThemeId =
      opts.codeTheme === 'light' || opts.codeTheme === 'dark' ? opts.codeTheme : th.dark ? 'dark' : 'light';
    const ct = CODE_THEMES[themeId];
    const lineNumbers = opts.lineNumbers !== false;

    b.clear().background(linear(135, th.accent, th.accent2));
    const onBg = readable(th.onAccent, th.accent2, 3);

    const footerH = Math.round(unit * 0.05);
    const gap = Math.round(unit * 0.04);
    let top = safe.y;
    const title = b.value('title', defaults);
    if (title !== null && title.trim()) {
      const h = Math.round(unit * 0.15);
      b.text(
        { x: safe.x, y: top, width: safe.width, height: h },
        title,
        {
          role: ROLE.onAccent,
          font: 'title',
          size: unit * 0.062,
          color: onBg,
          vAlign: 'middle',
        },
        'title',
      );
      top += h + gap;
    }
    const region = {
      x: safe.x,
      y: top,
      width: safe.width,
      height: safe.y + safe.height - footerH - gap - top,
    };

    // Font size: the longest line fits the card width and all lines fit its height.
    const lines = code.split('\n');
    const maxChars = Math.max(1, ...lines.map((l) => [...l].length));
    const digits = String(lines.length).length;
    const chromeH = Math.round(unit * 0.07);
    const cpad = Math.round(unit * 0.045);
    const gutterEm = lineNumbers ? digits * MONO_ADVANCE + 1.4 : 0;
    const fsW = (region.width - cpad * 2) / (maxChars * MONO_ADVANCE + gutterEm + 0.8);
    const fsH = (region.height - chromeH - cpad * 2) / (lines.length * CODE_LINE_HEIGHT);
    const fs = Math.max(8, Math.floor(Math.min(fsW, fsH, unit * 0.04) * 10) / 10);
    const codeH = Math.ceil(lines.length * fs * CODE_LINE_HEIGHT);
    const cardH = Math.min(region.height, chromeH + cpad * 2 + codeH);
    const card = {
      x: region.x,
      y: Math.round(region.y + (region.height - cardH) / 2),
      width: region.width,
      height: cardH,
    };
    const radius = Math.round(unit * 0.028);

    b.rect(card, {
      fill: solid(ct.background),
      radius,
      shadow: softShadow(unit, 0.7),
      name: t('templates.layers.window'),
    });
    const dot = Math.round(unit * 0.022);
    ['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
      b.ellipse(
        { x: card.x + cpad + i * dot * 1.75, y: card.y + (chromeH - dot) / 2, width: dot, height: dot },
        { fill: solid(color), name: t('templates.layers.windowButton') },
      );
    });
    const info = languageInfo(lang);
    const titleFs = Math.round(unit * 0.024);
    b.text(
      {
        x: card.x + cpad * 4,
        y: card.y + (chromeH - titleFs * 1.3) / 2,
        width: card.width - cpad * 8,
        height: titleFs * 1.3,
      },
      info.fileName,
      {
        role: 'tpl-code-file',
        font: 'code',
        size: titleFs,
        weight: 500,
        color: ct.muted,
        align: 'center',
        autoFit: false,
        name: t('templates.layers.fileName'),
      },
    );
    b.rect(
      { x: card.x, y: card.y + chromeH, width: card.width, height: Math.max(1, Math.round(unit * 0.0015)) },
      { fill: solid(ct.muted), opacity: 0.25, name: t('templates.layers.separator') },
    );

    const codeTop = card.y + chromeH + cpad;
    const gutterW = Math.round(gutterEm * fs);
    if (lineNumbers) {
      b.text(
        {
          x: card.x + cpad,
          y: codeTop,
          width: Math.round((digits * MONO_ADVANCE + 0.3) * fs),
          height: codeH,
        },
        lines.map((_, i) => String(i + 1)).join('\n'),
        {
          role: ROLE.codeLines,
          font: 'code',
          size: fs,
          weight: 400,
          color: ct.muted,
          align: 'right',
          lineHeight: CODE_LINE_HEIGHT,
          autoFit: false,
          name: t('templates.layers.lineNumbers'),
        },
      );
    }
    const id = b.text(
      { x: card.x + cpad + gutterW, y: codeTop, width: card.width - cpad * 2 - gutterW, height: codeH },
      code,
      {
        role: ROLE.code,
        font: 'code',
        size: fs,
        weight: 400,
        color: ct.foreground,
        lineHeight: CODE_LINE_HEIGHT,
        autoFit: false,
        spans: highlightSpans(code, lang, ct),
      },
      'code',
    );
    b.d.layers[id]!.name = `${t('templates.slots.code')} (${info.label})`;

    b.footer(safe.y + safe.height - footerH, footerH, { color: onBg });
    return { artboardIds: [b.artboardId] };
  },
};
