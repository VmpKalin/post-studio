import type { BrandTheme } from '@/templates/brand';
import { buildScratch, type TargetSize } from '@/templates/engine';
import type { TemplateContent, TemplateSpec } from '@/templates/types';

/** Scratch build that never throws (a broken template must not break a dialog). */
export function safeScratch(
  spec: TemplateSpec,
  size: TargetSize,
  theme: BrandTheme,
  content: TemplateContent,
) {
  try {
    return buildScratch(spec, size, { theme, content });
  } catch (err) {
    if (import.meta.env.DEV) console.warn('[templates] build failed', spec.id, err);
    return null;
  }
}
