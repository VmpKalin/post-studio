/** Built-in template library (built in code, nothing is downloaded). Order = gallery order. */
import type { TemplateSpec } from '../types';
import { beforeAfterTemplate } from './beforeAfter';
import { carouselTemplate } from './carousel';
import { codeTemplate } from './code';
import { collageTemplate } from './collage';
import { meetupTemplate } from './meetup';
import { quoteTemplate } from './quote';
import { screenshotTemplate } from './screenshot';
import { statTemplate } from './stat';
import { youtubeTemplate } from './youtube';

export const BUILTIN_TEMPLATES: TemplateSpec[] = [
  screenshotTemplate,
  codeTemplate,
  quoteTemplate,
  statTemplate,
  collageTemplate,
  beforeAfterTemplate,
  meetupTemplate,
  carouselTemplate,
  youtubeTemplate,
];

export function getBuiltinTemplate(id: string): TemplateSpec | undefined {
  return BUILTIN_TEMPLATES.find((tpl) => tpl.id === id);
}
