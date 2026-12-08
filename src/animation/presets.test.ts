import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createImageLayer, createShapeLayer, createTextLayer } from '@/core/doc';
import type { Layer } from '@/core/types';
import { sample } from './sample';
import {
  addKeyframeAt,
  applyCollageStagger,
  applyPreset,
  collageCells,
  deleteKeyframe,
  getPreset,
  moveKeyframe,
  presetParams,
  presetsFor,
  PRESETS,
  setKeyframeEasing,
  setKeyframeValue,
  COLLAGE_ROLE,
} from './presets';
import { abId, docWith } from './testDoc';

const box = { x: 100, y: 100, width: 200, height: 100 };

function layers() {
  const img = createImageLayer('ab', 'asset', box);
  const txt = createTextLayer('ab', box, 'Ріст 98%');
  const hl = createShapeLayer('ab', 'highlighter', box);
  return { img, txt, hl };
}

describe('presets', () => {
  it('every preset builds keyframes that start and end at the identity-relevant values', () => {
    const { img, txt, hl } = layers();
    const doc = docWith([img, txt, hl]);
    const ab = doc.artboards[0]!;
    const target = (id: string): Layer => {
      if (id === 'kenBurns') return doc.layers[img.id]!;
      if (['typewriter', 'wordReveal', 'counter'].includes(id)) return doc.layers[txt.id]!;
      if (id === 'collageStagger') return { ...doc.layers[img.id]!, role: COLLAGE_ROLE };
      return doc.layers[hl.id]!;
    };
    for (const def of PRESETS) {
      const l = target(def.id);
      expect(def.appliesTo(l)).toBe(true);
      const p = def.defaults(l, ab);
      const kfs = def.build(l, ab, p);
      expect(kfs.length).toBeGreaterThanOrEqual(2);
      const end = Math.max(...kfs.map((k) => k.t));
      const startT = Math.min(...kfs.map((k) => k.t));
      expect(end - startT).toBeCloseTo(p.duration);
      const last = sample({ keyframes: kfs }, end + 1);
      // Every preset ends at rest (identity), except Ken Burns which ends zoomed in.
      if (def.id === 'kenBurns') expect(last.scale).toBeCloseTo(1.15);
      else {
        expect(last.dx).toBe(0);
        expect(last.dy).toBe(0);
        expect(last.scale).toBe(1);
        expect(last.opacity).toBe(1);
        expect(last.reveal).toBe(1);
        expect(last.sweep).toBe(1);
      }
    }
  });

  it('specific keyframes: fade, slides, pop, typewriter, counter, sweep', () => {
    const { hl, txt } = layers();
    const doc = docWith([hl, txt]);
    const ab = doc.artboards[0]!;
    const l = doc.layers[hl.id]!;
    const build = (id: string, over = {}) => {
      const def = getPreset(id)!;
      return def.build(l, ab, { ...def.defaults(l, ab), ...over });
    };
    expect(build('fadeIn', { delay: 200, duration: 500 })).toEqual([
      { t: 200, opacity: 0 },
      { t: 700, opacity: 1, easing: 'easeOut' },
    ]);
    expect(build('slideLeft')[0]).toMatchObject({ t: 0, dx: -200, opacity: 0 });
    expect(build('slideRight')[0]).toMatchObject({ dx: 200 });
    expect(build('slideTop')[0]).toMatchObject({ dy: -200 });
    expect(build('slideBottom', { fade: false })[0]).toEqual({ t: 0, dy: 200 });
    expect(build('popIn')[0]).toMatchObject({ scale: 0.6, opacity: 0 });
    expect(build('popIn')[1]).toMatchObject({ easing: 'backOut' });
    expect(build('highlightSweep')[0]).toMatchObject({ sweep: 0 });
    const t = doc.layers[txt.id]!;
    const tw = getPreset('typewriter')!;
    expect(tw.build(t, ab, tw.defaults(t, ab))[0]).toMatchObject({ reveal: 0 });
    expect(getPreset('counter')!.appliesTo(t)).toBe(true);
    expect(getPreset('counter')!.appliesTo({ ...t, text: 'no number' } as Layer)).toBe(false);
  });

  it('lists only applicable per-layer presets', () => {
    const { img, txt, hl } = layers();
    expect(presetsFor(img).map((p) => p.id)).toContain('kenBurns');
    expect(presetsFor(img).map((p) => p.id)).not.toContain('typewriter');
    expect(presetsFor(txt).map((p) => p.id)).toContain('typewriter');
    expect(presetsFor(hl).map((p) => p.id)).toContain('highlightSweep');
    expect(presetsFor(hl).map((p) => p.id)).not.toContain('collageStagger');
  });

  it('applyPreset stores keyframes and params and creates / extends the timeline', () => {
    const { txt } = layers();
    let doc = docWith([txt]);
    doc = produce(doc, (d) => {
      expect(applyPreset(d, txt.id, 'fadeIn', { delay: 4000, duration: 1000 })).toBe(true);
    });
    const l = doc.layers[txt.id]!;
    expect(l.anim?.preset).toEqual({
      id: 'fadeIn',
      params: { duration: 1000, delay: 4000, easing: 'easeOut' },
    });
    expect(doc.artboards[0]!.timeline).toEqual({ duration: 5300, fps: 30, loop: true });
    // Re-tune keeps other params.
    doc = produce(doc, (d) => {
      applyPreset(d, txt.id, 'fadeIn', { easing: 'linear' });
    });
    expect(presetParams(getPreset('fadeIn')!, doc.layers[txt.id]!, doc.artboards[0]!)).toMatchObject({
      delay: 4000,
      duration: 1000,
      easing: 'linear',
    });
    // Not applicable: returns false and changes nothing.
    const before = doc;
    doc = produce(doc, (d) => {
      expect(applyPreset(d, txt.id, 'kenBurns')).toBe(false);
    });
    expect(doc).toBe(before);
  });

  it('collage stagger animates cells in reading order with growing delays', () => {
    const cells = [
      { x: 520, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 520 },
    ].map((p, i) => ({
      ...createImageLayer('ab', `a${i}`, { ...p, width: 480, height: 480 }),
      role: COLLAGE_ROLE,
    }));
    let doc = docWith(cells);
    expect(collageCells(doc, abId(doc)).map((c) => c.id)).toEqual([cells[1]!.id, cells[0]!.id, cells[2]!.id]);
    let n = 0;
    doc = produce(doc, (d) => {
      n = applyCollageStagger(d, abId(d), { stagger: 200, duration: 400, delay: 100 });
    });
    expect(n).toBe(3);
    const starts = [cells[1]!, cells[0]!, cells[2]!].map((c) => doc.layers[c.id]!.anim!.keyframes[0]!.t);
    expect(starts).toEqual([100, 300, 500]);
  });

  it('keyframe edits: move keeps time order, add samples current values, delete removes the animation', () => {
    const { hl } = layers();
    let doc = docWith([hl]);
    doc = produce(doc, (d) => {
      applyPreset(d, hl.id, 'fadeIn', { duration: 1000 });
    });
    let idx = -1;
    doc = produce(doc, (d) => {
      idx = moveKeyframe(d.layers[hl.id]!.anim!, 0, 2000);
    });
    expect(idx).toBe(1);
    expect(doc.layers[hl.id]!.anim!.keyframes.map((k) => k.t)).toEqual([1000, 2000]);
    doc = produce(doc, (d) => {
      idx = addKeyframeAt(d, hl.id, 1500);
    });
    expect(idx).toBe(1);
    expect(doc.layers[hl.id]!.anim!.keyframes[1]).toEqual({ t: 1500, opacity: 0.5 });
    doc = produce(doc, (d) => {
      setKeyframeValue(d, hl.id, 1, 'dx', 40);
      setKeyframeEasing(d, hl.id, 1, 'bounceOut');
    });
    expect(doc.layers[hl.id]!.anim!.keyframes[1]).toEqual({
      t: 1500,
      opacity: 0.5,
      dx: 40,
      easing: 'bounceOut',
    });
    doc = produce(doc, (d) => {
      deleteKeyframe(d, hl.id, 0);
      deleteKeyframe(d, hl.id, 0);
      deleteKeyframe(d, hl.id, 0);
    });
    expect(doc.layers[hl.id]!.anim).toBeUndefined();
  });
});
