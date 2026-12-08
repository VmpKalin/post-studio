/**
 * Running templates: choose the artboard to build on, build into an Immer draft (one undo step inside
 * store.apply), or build into a throwaway scratch document (gallery previews, batch mode, tests).
 */
import type { Draft } from 'immer';
import { produce } from 'immer';
import { createArtboard, createDocument, getArtboard } from '@/core/doc';
import { getFormat } from '@/core/formats';
import { addArtboard } from '@/core/ops';
import type { Id, PostDocument } from '@/core/types';
import { t } from '@/i18n';
import type { BrandTheme } from './brand';
import { resolveOptions, type BuildResult, type TemplateContent, type TemplateSpec } from './types';

/** The size a scratch / new artboard gets: a format preset id or explicit pixels. */
export type TargetSize = { formatId: string; width?: number; height?: number };

/**
 * Artboard to build on: the active one when it is empty (and has the template's preferred size),
 * otherwise a new artboard inserted after it. Never destroys existing work.
 */
export function chooseTarget(
  d: Draft<PostDocument>,
  activeId: Id,
  spec: Pick<TemplateSpec, 'preferredFormat' | 'size' | 'labelKey' | 'label'>,
): Id {
  const active = getArtboard(d as PostDocument, activeId) ?? d.artboards[0]!;
  const f = spec.preferredFormat ? getFormat(spec.preferredFormat) : undefined;
  const pref = spec.size ?? (f ? { width: f.width, height: f.height, formatId: f.id } : undefined);
  const sizeOk = !pref || (active.width === pref.width && active.height === pref.height);
  if (active.children.length === 0 && sizeOk) return active.id;
  const nb = createArtboard(pref ? pref.formatId : active.formatId, templateName(spec), {
    width: pref?.width ?? active.width,
    height: pref?.height ?? active.height,
  });
  addArtboard(d, nb, d.artboards.findIndex((a) => a.id === active.id) + 1);
  return nb.id;
}

export function templateName(spec: Pick<TemplateSpec, 'labelKey' | 'label'>): string {
  return spec.label ?? t(spec.labelKey);
}

/** Size a design of this template gets when the active artboard has `active` size. */
export function targetSizeFor(spec: TemplateSpec, active: TargetSize): TargetSize {
  if (spec.size) return { ...spec.size };
  const f = spec.preferredFormat ? getFormat(spec.preferredFormat) : undefined;
  return f ? { formatId: f.id, width: f.width, height: f.height } : active;
}

export interface RunInput {
  theme: BrandTheme;
  content: TemplateContent;
}

/** Build a template into a draft on a chosen artboard. Options get their defaults. */
export function runTemplate(
  d: Draft<PostDocument>,
  artboardId: Id,
  spec: TemplateSpec,
  input: RunInput,
): BuildResult {
  const content: TemplateContent = { ...input.content, options: resolveOptions(spec, input.content.options) };
  return spec.build({ d, artboardId, theme: input.theme, content });
}

/** Build a template into a fresh scratch document of the given size. */
export function buildScratch(
  spec: TemplateSpec,
  size: TargetSize,
  input: RunInput,
  opts: { handle?: string } = {},
): { doc: PostDocument; result: BuildResult } {
  const base = createDocument({ formatId: size.formatId, ...(opts.handle ? { handle: opts.handle } : {}) });
  if (size.width && size.height) {
    base.artboards[0]!.width = size.width;
    base.artboards[0]!.height = size.height;
    if (!getFormat(size.formatId)) base.artboards[0]!.formatId = 'custom';
  }
  let result: BuildResult = { artboardIds: [] };
  const doc = produce(base, (d) => {
    result = runTemplate(d, d.artboards[0]!.id, spec, input);
  });
  return { doc, result };
}
