/**
 * Sticker icons: a curated set of lucide icon nodes drawn as Path2D in a 24x24 view box scaled
 * (uniformly, centered) into the layer box. Stroke uses the layer color and strokeWidth (in icon
 * units, like lucide's stroke-width), with an optional fill.
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  Bell,
  Bookmark,
  Braces,
  Bug,
  Calendar,
  Camera,
  Check,
  CircleCheck,
  CircleExclamationPoint,
  CircleX,
  Clock,
  Cloud,
  Code,
  CodeXml,
  Cpu,
  Database,
  Eye,
  EyeOff,
  FaceSlightlySmiling,
  Flame,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Globe,
  Hash,
  Heart,
  Info,
  Key,
  Laptop,
  Lightbulb,
  Link,
  Lock,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Mic,
  PartyPopper,
  Rocket,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Terminal,
  ThumbsUp,
  TriangleExclamationPoint,
  Trophy,
  Users,
  Wifi,
  X,
  Zap,
  type IconNode,
} from 'lucide';
import type { Color, Fill } from '@/core/types';
import { roundedRectPath } from './geometry';
import { fillStyleFor } from './paint';
import type { Ctx2D } from './types';

const ICONS: Record<string, IconNode> = {
  'arrow-right': ArrowRight,
  'arrow-left': ArrowLeft,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  'arrow-up-right': ArrowUpRight,
  check: Check,
  x: X,
  'circle-check': CircleCheck,
  'circle-x': CircleX,
  star: Star,
  heart: Heart,
  'thumbs-up': ThumbsUp,
  sparkles: Sparkles,
  flame: Flame,
  zap: Zap,
  rocket: Rocket,
  lightbulb: Lightbulb,
  bug: Bug,
  code: Code,
  'code-xml': CodeXml,
  braces: Braces,
  terminal: Terminal,
  'git-branch': GitBranch,
  'git-commit-horizontal': GitCommitHorizontal,
  'git-pull-request': GitPullRequest,
  cpu: Cpu,
  database: Database,
  server: Server,
  cloud: Cloud,
  laptop: Laptop,
  globe: Globe,
  wifi: Wifi,
  lock: Lock,
  key: Key,
  'shield-check': ShieldCheck,
  eye: Eye,
  'eye-off': EyeOff,
  link: Link,
  hash: Hash,
  'at-sign': AtSign,
  info: Info,
  'triangle-exclamation-point': TriangleExclamationPoint,
  'circle-exclamation-point': CircleExclamationPoint,
  'message-circle': MessageCircle,
  'message-square': MessageSquare,
  send: Send,
  bell: Bell,
  bookmark: Bookmark,
  calendar: Calendar,
  clock: Clock,
  'map-pin': MapPin,
  users: Users,
  mic: Mic,
  camera: Camera,
  target: Target,
  trophy: Trophy,
  megaphone: Megaphone,
  'party-popper': PartyPopper,
  'face-slightly-smiling': FaceSlightlySmiling,
};

export interface StickerDef {
  /** lucide icon name (kebab-case); stored in StickerLayer.iconId. */
  id: string;
  /** i18n key of the human label. */
  labelKey?: string;
}

export const STICKERS: StickerDef[] = Object.keys(ICONS).map((id) => ({
  id,
  labelKey: `render.stickers.${id}`,
}));

/** Raw lucide icon node for a sticker id (for UI previews). */
export function stickerIconNode(id: string): IconNode | undefined {
  return ICONS[id];
}

/* ---------- Icon node -> Path2D ---------- */

const num = (v: string | number | undefined, d = 0): number => {
  const n = typeof v === 'number' ? v : parseFloat(v ?? '');
  return Number.isFinite(n) ? n : d;
};

function parsePoints(s: string | number | undefined): number[] {
  return String(s ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n));
}

/** Convert one SVG element of an icon node to a Path2D; null for unsupported tags. */
export function iconElementPath(tag: string, a: Record<string, string | number | undefined>): Path2D | null {
  switch (tag) {
    case 'path':
      return a.d ? new Path2D(String(a.d)) : null;
    case 'circle': {
      const p = new Path2D();
      const cx = num(a.cx);
      const cy = num(a.cy);
      const r = num(a.r);
      p.moveTo(cx + r, cy);
      p.arc(cx, cy, r, 0, Math.PI * 2);
      p.closePath();
      return p;
    }
    case 'ellipse': {
      const p = new Path2D();
      const cx = num(a.cx);
      const cy = num(a.cy);
      const rx = num(a.rx);
      const ry = num(a.ry);
      p.moveTo(cx + rx, cy);
      p.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      p.closePath();
      return p;
    }
    case 'rect': {
      const p = new Path2D();
      const rx = num(a.rx, num(a.ry));
      roundedRectPath(p, num(a.x), num(a.y), num(a.width), num(a.height), rx);
      return p;
    }
    case 'line': {
      const p = new Path2D();
      p.moveTo(num(a.x1), num(a.y1));
      p.lineTo(num(a.x2), num(a.y2));
      return p;
    }
    case 'polyline':
    case 'polygon': {
      const v = parsePoints(a.points);
      if (v.length < 4) return null;
      const p = new Path2D();
      p.moveTo(v[0]!, v[1]!);
      for (let i = 2; i + 1 < v.length; i += 2) p.lineTo(v[i]!, v[i + 1]!);
      if (tag === 'polygon') p.closePath();
      return p;
    }
    default:
      return null;
  }
}

const pathCache = new Map<string, Path2D[]>();

function iconPaths(id: string): Path2D[] | null {
  const hit = pathCache.get(id);
  if (hit) return hit;
  const node = ICONS[id];
  if (!node || typeof Path2D === 'undefined') return null;
  const paths: Path2D[] = [];
  for (const [tag, attrs] of node) {
    const p = iconElementPath(tag, attrs);
    if (p) paths.push(p);
  }
  pathCache.set(id, paths);
  return paths;
}

export interface StickerStyle {
  color: Color;
  /** In icon units (24 px view box); lucide's default is 2. */
  strokeWidth: number;
  fill?: Fill;
}

/** Draw a sticker icon into (0,0,width,height) of the current transform. */
export function drawSticker(
  ctx: Ctx2D,
  iconId: string,
  width: number,
  height: number,
  style: StickerStyle,
): void {
  const paths = iconPaths(iconId);
  if (!paths || width === 0 || height === 0) return;
  const s = Math.min(Math.abs(width), Math.abs(height)) / 24;
  if (s <= 0) return;
  ctx.save();
  ctx.translate(width / 2 - 12 * s, height / 2 - 12 * s);
  ctx.scale(s, s);
  const fs = style.fill ? fillStyleFor(ctx, style.fill, 24, 24) : null;
  if (fs) {
    ctx.fillStyle = fs;
    for (const p of paths) ctx.fill(p);
  }
  if (style.strokeWidth > 0) {
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const p of paths) ctx.stroke(p);
  }
  ctx.restore();
}
