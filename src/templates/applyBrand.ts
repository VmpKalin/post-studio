/**
 * "Apply brand to this post": restyle template layers by role (fonts, colors, handle, logo) and solid
 * backgrounds. Layers without a template role are left alone. Pure over an Immer draft (one undo step).
 */
import type { Draft } from 'immer';
import { fitContain } from '@/core/doc';
import type { Fill, Layer, PostDocument } from '@/core/types';
import type { BrandTheme } from './brand';
import { ROLE, fontWeight } from './builder';

type D = Draft<PostDocument>;

const TITLE_ROLES = new Set<string>([ROLE.title, 'frame-title']);
const BODY_ROLES = new Set<string>([ROLE.body, 'frame-subtitle']);
const HANDLE_ROLES = new Set<string>([ROLE.handle, 'frame-handle']);
const CODE_ROLES = new Set<string>([ROLE.code, ROLE.codeLines, 'tpl-code-file']);

function setFont(l: Draft<Layer>, family: string): void {
  if (l.type !== 'text') return;
  l.fontFamily = family;
  l.fontWeight = fontWeight(family, l.fontWeight);
}

function recolorFill(f: Fill, color: string): Fill {
  return f.type === 'solid' ? { type: 'solid', color } : f;
}

export interface ApplyBrandStats {
  layers: number;
  artboards: number;
}

export function applyBrandToDoc(d: D, theme: BrandTheme): ApplyBrandStats {
  let layers = 0;
  let artboards = 0;
  if (theme.handle) d.settings.handle = theme.handle;
  for (const ab of d.artboards) {
    if (ab.background.type === 'solid' && ab.background.color !== theme.bg) {
      ab.background = { type: 'solid', color: theme.bg };
      artboards++;
    }
  }
  if (theme.logo && !d.assets[theme.logo.id]) d.assets[theme.logo.id] = { ...theme.logo };
  for (const l of Object.values(d.layers)) {
    const role = l.role;
    if (!role) continue;
    let touched = true;
    if (TITLE_ROLES.has(role)) {
      setFont(l, theme.fonts.title);
      if (l.type === 'text') l.color = theme.text;
    } else if (BODY_ROLES.has(role)) {
      setFont(l, theme.fonts.body);
      if (l.type === 'text') l.color = theme.text;
    } else if (role === ROLE.muted) {
      setFont(l, theme.fonts.body);
      if (l.type === 'text') l.color = theme.muted;
    } else if (HANDLE_ROLES.has(role)) {
      setFont(l, theme.fonts.body);
      if (l.type === 'text' && theme.handle) {
        l.text = theme.handle;
        l.name = theme.handle;
      }
    } else if (CODE_ROLES.has(role)) {
      setFont(l, theme.fonts.code);
    } else if (role === ROLE.accentText) {
      if (l.type === 'text') l.color = theme.accent;
    } else if (role === ROLE.onAccent) {
      if (l.type === 'text') l.color = theme.onAccent;
      else if (l.type === 'sticker') l.color = theme.onAccent;
    } else if (role === ROLE.accent || role === ROLE.accent2 || role === ROLE.surface) {
      const color =
        role === ROLE.accent ? theme.accent : role === ROLE.accent2 ? theme.accent2 : theme.surface;
      if (l.type === 'shape') l.fill = recolorFill(l.fill, color) as Draft<Fill>;
      else if (l.type === 'sticker') l.color = color;
      else touched = false;
    } else if (role === ROLE.logo && l.type === 'image' && theme.logo) {
      // New logo into the same box height, keeping the left edge.
      const box = {
        x: l.transform.x,
        y: l.transform.y,
        width: l.transform.width * 3,
        height: l.transform.height,
      };
      const fit = fitContain(theme.logo.width, theme.logo.height, box);
      l.assetId = theme.logo.id;
      l.crop = { x: 0, y: 0, width: 1, height: 1 };
      Object.assign(l.transform, { width: fit.width, height: fit.height, y: fit.y });
    } else touched = false;
    if (touched) layers++;
  }
  return { layers, artboards };
}
