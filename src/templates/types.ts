/**
 * Template engine types. A template is a function that builds normal, editable layers into an Immer
 * draft (one undo step when run inside store.apply). Slotted layers carry LayerBase.slot so
 * "new from template" and batch mode know what to ask for.
 */
import type { Draft } from 'immer';
import type { AssetMeta, Id, PostDocument } from '@/core/types';
import type { BrandTheme } from './brand';

export type SlotKind = 'text' | 'photo';

export interface SlotSpec {
  key: string;
  kind: SlotKind;
  /** i18n key of the field label (built-ins) ... */
  labelKey?: string;
  /** ... or a literal label (user templates). */
  label?: string;
  /** Text area instead of a single line. */
  multiline?: boolean;
  /** Code text area (monospace, language picker). */
  code?: boolean;
  /** May stay empty: the layer is left out (text) or keeps a placeholder (photo). */
  optional?: boolean;
}

export type OptionValue = string | number | boolean;

export interface OptionSpec {
  key: string;
  labelKey: string;
  type: 'select' | 'number' | 'toggle';
  default: OptionValue;
  /** select: values with i18n label keys or literal labels. */
  choices?: { value: string; labelKey?: string; label?: string }[];
  min?: number;
  max?: number;
}

/** What the user filled in. Missing text falls back to the template's default copy. */
export interface TemplateContent {
  text: Record<string, string>;
  photos: Record<string, AssetMeta>;
  options: Record<string, OptionValue>;
}

export const EMPTY_CONTENT: TemplateContent = { text: {}, photos: {}, options: {} };

export interface BuildContext {
  d: Draft<PostDocument>;
  /** Artboard to build on (already chosen; templates replace its content). */
  artboardId: Id;
  theme: BrandTheme;
  content: TemplateContent;
}

export interface BuildResult {
  /** Artboards the design occupies (carousel: several), first = the one to show. */
  artboardIds: Id[];
  /** Image layer that should get its background removed after the build (YouTube thumbnail). */
  cutoutLayerId?: Id;
}

export interface TemplateSpec {
  id: string;
  /** i18n key of the name (built-ins) ... */
  labelKey: string;
  /** ... or a literal name (user templates). */
  label?: string;
  descriptionKey: string;
  /** Format the template is designed for; the gallery builds on a new artboard of it when the active one differs. */
  preferredFormat?: string;
  /** Fixed artboard size (user templates keep the size they were saved with). */
  size?: { width: number; height: number; formatId: string };
  options?: OptionSpec[];
  /** Slots for the given options (a carousel with N tips has N tip slots). */
  slots(options: Record<string, OptionValue>): SlotSpec[];
  /** Default copy for text slots (localized at call time). */
  defaults(options: Record<string, OptionValue>): Record<string, string>;
  build(ctx: BuildContext): BuildResult;
}

/** Option values with defaults applied. */
export function resolveOptions(
  spec: TemplateSpec,
  given: Record<string, OptionValue> = {},
): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {};
  for (const o of spec.options ?? []) {
    let v = given[o.key] ?? o.default;
    if (o.type === 'number') {
      const n = Number(v);
      v = Math.round(
        Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, Number.isFinite(n) ? n : Number(o.default))),
      );
    } else if (o.type === 'toggle') v = Boolean(v);
    else if (o.choices && !o.choices.some((c) => c.value === v)) v = o.default;
    out[o.key] = v;
  }
  return out;
}
