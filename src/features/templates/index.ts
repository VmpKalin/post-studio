/**
 * Templates, brand kit and batch mode (Phase 6). Registers dialogs, menu items, shortcuts, the brand
 * kit doc initializer and the built-in templates of this module.
 *
 * Kept light on purpose: icons, React.lazy dialogs, the tiny brand kit initializer and a list of ids.
 * The template engine, highlighter and dialogs load on first use.
 */
import { lazy } from 'react';
import { BookmarkPlus, Images, LayoutTemplate, Paintbrush, Palette } from 'lucide-react';
import type { Draft } from 'immer';
import { registerShortcut } from '@/core/shortcuts';
import { editor } from '@/core/store';
import type { PostDocument } from '@/core/types';
import {
  registerDialog,
  registerDocInitializer,
  registerMenuItem,
  registerTemplate,
} from '@/plugins/registry';
import { brandDocInitializer } from './brand/kit';

export const TEMPLATE_DIALOGS = {
  gallery: 'templates',
  brandKit: 'brand-kit',
  batch: 'batch',
  save: 'save-template',
} as const;

/** Built-in template ids and names (the code itself is in the lazy templates chunk). */
const BUILTIN_IDS: [string, string][] = [
  ['screenshot', 'templates.builtin.screenshot.name'],
  ['code', 'templates.builtin.code.name'],
  ['quote', 'templates.builtin.quote.name'],
  ['stat', 'templates.builtin.stat.name'],
  ['event-collage', 'templates.builtin.collage.name'],
  ['before-after', 'templates.builtin.beforeAfter.name'],
  ['meetup', 'templates.builtin.meetup.name'],
  ['carousel-tips', 'templates.builtin.carousel.name'],
  ['youtube-thumb', 'templates.builtin.youtube.name'],
];

let runtime: typeof import('./runtime') | null = null;

/**
 * Load the template engine. Other modules call this before using a registered TemplateDef's build()
 * (it is synchronous and needs the engine in memory).
 */
export async function ensureTemplatesReady(): Promise<void> {
  runtime ??= await import('./runtime');
}

function toggleDialog(id: string): void {
  const s = editor();
  s.setUi({ dialog: s.ui.dialog === id ? null : id });
}

export function registerTemplates(): void {
  registerDocInitializer(brandDocInitializer);

  registerDialog({ id: TEMPLATE_DIALOGS.gallery, Component: lazy(() => import('./ui/TemplatesDialog')) });
  registerDialog({ id: TEMPLATE_DIALOGS.brandKit, Component: lazy(() => import('./ui/BrandKitDialog')) });
  registerDialog({ id: TEMPLATE_DIALOGS.batch, Component: lazy(() => import('./ui/BatchDialog')) });
  registerDialog({ id: TEMPLATE_DIALOGS.save, Component: lazy(() => import('./ui/SaveTemplateDialog')) });

  registerMenuItem({
    id: 'templates-gallery',
    labelKey: 'templates.menu.gallery',
    icon: LayoutTemplate,
    keys: 'shift+mod+t',
    section: 'create',
    run: () => editor().setUi({ dialog: TEMPLATE_DIALOGS.gallery }),
  });
  registerMenuItem({
    id: 'templates-save',
    labelKey: 'templates.menu.saveTemplate',
    icon: BookmarkPlus,
    section: 'create',
    run: () => editor().setUi({ dialog: TEMPLATE_DIALOGS.save }),
  });
  registerMenuItem({
    id: 'templates-batch',
    labelKey: 'templates.menu.batch',
    icon: Images,
    keys: 'shift+mod+b',
    section: 'create',
    run: () => editor().setUi({ dialog: TEMPLATE_DIALOGS.batch }),
  });
  registerMenuItem({
    id: 'templates-brand-kit',
    labelKey: 'templates.menu.brandKit',
    icon: Palette,
    keys: 'shift+mod+k',
    section: 'create',
    run: () => editor().setUi({ dialog: TEMPLATE_DIALOGS.brandKit }),
  });
  registerMenuItem({
    id: 'templates-apply-brand',
    labelKey: 'templates.menu.applyBrand',
    icon: Paintbrush,
    section: 'create',
    run: () => void ensureTemplatesReady().then(() => runtime!.applyBrandToCurrentPost()),
  });

  const shortcut = (id: string, keys: string, labelKey: string, dialog: string) =>
    registerShortcut({
      id,
      keys: [keys],
      labelKey,
      groupKey: 'shortcutGroups.file',
      run: () => toggleDialog(dialog),
    });
  shortcut('templates-gallery', 'shift+mod+t', 'templates.menu.gallery', TEMPLATE_DIALOGS.gallery);
  shortcut('templates-brand-kit', 'shift+mod+k', 'templates.menu.brandKit', TEMPLATE_DIALOGS.brandKit);
  shortcut('templates-batch', 'shift+mod+b', 'templates.menu.batch', TEMPLATE_DIALOGS.batch);

  // Registry entries for other modules (AI "make a post"): default copy, brand kit without logo.
  for (const [id, labelKey] of BUILTIN_IDS) {
    registerTemplate({
      id,
      labelKey,
      build({ doc, artboardId }) {
        if (!runtime) throw new Error('Templates are not loaded: await ensureTemplatesReady() first');
        runtime.buildBuiltinSync(id, doc as Draft<PostDocument>, artboardId);
      },
    });
  }
}
