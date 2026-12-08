import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createGroupLayer, createImageLayer, createShapeLayer, createTextLayer } from '@/core/doc';
import type {
  GroupLayer,
  ImageLayer,
  Layer,
  LayerAnimation,
  MaskLayer,
  ShapeLayer,
  TextLayer,
} from '@/core/types';
import { animateDocument, WIPE_GROUP_SUFFIX, WIPE_MASK_SUFFIX } from './animate';
import { applyCollageStagger, applyPreset, COLLAGE_ROLE } from './presets';
import { abId, docWith } from './testDoc';

const box = { x: 100, y: 200, width: 200, height: 100 };
const withAnim = <L extends Layer>(l: L, anim: LayerAnimation): L => ({ ...l, anim });
const hold = (v: Omit<LayerAnimation['keyframes'][number], 't'>): LayerAnimation => ({
  keyframes: [{ t: 0, ...v }],
});

describe('animateDocument', () => {
  it('returns the same document when nothing animates', () => {
    const doc = docWith([createShapeLayer('ab', 'rect', box)]);
    expect(animateDocument(doc, abId(doc), 500)).toBe(doc);
    const fadedIn = docWith([
      withAnim(createShapeLayer('ab', 'rect', box), {
        keyframes: [
          { t: 0, opacity: 0 },
          { t: 100, opacity: 1 },
        ],
      }),
    ]);
    // After the animation ends everything is at identity: no derived copy.
    expect(animateDocument(fadedIn, abId(fadedIn), 1000)).toBe(fadedIn);
  });

  it('moves, scales about the center and rotates; never mutates; shares untouched layers', () => {
    const still = createShapeLayer('ab', 'rect', box);
    const moving = withAnim(
      createShapeLayer('ab', 'rect', box),
      hold({ dx: 10, dy: -20, scale: 2, rotation: 15 }),
    );
    moving.stroke = { enabled: true, color: '#000', width: 4 };
    const doc = docWith([still, moving]);
    const snapshot = JSON.stringify(doc);
    const out = animateDocument(doc, abId(doc), 0);
    expect(JSON.stringify(doc)).toBe(snapshot);
    expect(out).not.toBe(doc);
    expect(out.layers[still.id]).toBe(doc.layers[still.id]);
    expect(out.artboards).toBe(doc.artboards);
    const m = out.layers[moving.id] as ShapeLayer;
    // Center (200, 250) + (10, -20) = (210, 230); size doubled.
    expect(m.transform).toMatchObject({ x: 10, y: 130, width: 400, height: 200, rotation: 15 });
    expect(m.stroke.width).toBe(8);
  });

  it('multiplies opacity', () => {
    const l = withAnim({ ...createShapeLayer('ab', 'rect', box), opacity: 0.8 }, hold({ opacity: 0.5 }));
    const doc = docWith([l]);
    expect(animateDocument(doc, abId(doc), 0).layers[l.id]!.opacity).toBeCloseTo(0.4);
  });

  it('scales text content with the box', () => {
    const l = withAnim(
      createTextLayer('ab', box, 'Hi', { fontSize: 40, letterSpacing: 2 }),
      hold({ scale: 0.5 }),
    );
    const doc = docWith([l]);
    const out = animateDocument(doc, abId(doc), 0).layers[l.id] as TextLayer;
    expect(out.fontSize).toBe(20);
    expect(out.letterSpacing).toBe(1);
  });

  it('text reveal: typewriter, word by word and counter', () => {
    const tw = createTextLayer('ab', box, 'Hello world');
    const words = createTextLayer('ab', box, 'one two three four');
    const counter = createTextLayer('ab', box, 'Ріст 1 000+');
    let doc = docWith([tw, words, counter]);
    doc = produce(doc, (d) => {
      applyPreset(d, tw.id, 'typewriter', { duration: 1000 });
      applyPreset(d, words.id, 'wordReveal', { duration: 1000 });
      applyPreset(d, counter.id, 'counter', { duration: 1000, easing: 'linear' });
    });
    const at = (t: number, id: string) => (animateDocument(doc, abId(doc), t).layers[id] as TextLayer).text;
    expect(at(0, tw.id)).toBe('');
    expect(at(500, tw.id)).toBe('Hello ');
    expect(at(1000, tw.id)).toBe('Hello world');
    expect(at(500, words.id)).toBe('one two');
    expect(at(250, counter.id)).toBe('Ріст 250+');
    expect(at(2000, counter.id)).toBe('Ріст 1 000+');
  });

  it('keeps the autoFit size while text is revealed', () => {
    const l = createTextLayer('ab', { ...box, height: 30 }, 'A rather long headline that needs to shrink', {
      fontSize: 80,
      autoFit: true,
    });
    let doc = docWith([l]);
    doc = produce(doc, (d) => {
      applyPreset(d, l.id, 'typewriter', { duration: 1000 });
    });
    const out = animateDocument(doc, abId(doc), 100).layers[l.id] as TextLayer;
    expect(out.autoFit).toBe(false);
    expect(out.fontSize).toBeLessThan(80);
  });

  it('sweep grows a rect from its left edge', () => {
    const l = withAnim(createShapeLayer('ab', 'rect', box), hold({ sweep: 0.25 }));
    const doc = docWith([l]);
    const out = animateDocument(doc, abId(doc), 0).layers[l.id] as ShapeLayer;
    expect(out.transform).toMatchObject({ x: 100, y: 200, width: 50, height: 100 });
  });

  it('sweep wipes other layers through a synthetic masked group in place of the layer', () => {
    const below = createShapeLayer('ab', 'rect', box);
    const hl = withAnim(createShapeLayer('ab', 'highlighter', box), hold({ sweep: 0.5 }));
    const above = createShapeLayer('ab', 'rect', box);
    const doc = docWith([below, hl, above]);
    const out = animateDocument(doc, abId(doc), 0);
    const gid = hl.id + WIPE_GROUP_SUFFIX;
    expect(out.artboards[0]!.children).toEqual([below.id, gid, above.id]);
    const g = out.layers[gid] as GroupLayer;
    const mask = out.layers[hl.id + WIPE_MASK_SUFFIX] as MaskLayer;
    expect(g.children).toEqual([mask.id, hl.id]);
    expect(out.layers[hl.id]!.parentId).toBe(gid);
    // Right edge of the mask at the middle of the layer box.
    expect(mask.transform.x + mask.transform.width).toBeCloseTo(200);
    // The original document is untouched.
    expect(doc.artboards[0]!.children).toEqual([below.id, hl.id, above.id]);
    expect(doc.layers[gid]).toBeUndefined();
  });

  it('sweep 0 hides the layer', () => {
    const l = withAnim(createShapeLayer('ab', 'highlighter', box), hold({ sweep: 0 }));
    const doc = docWith([l]);
    expect(animateDocument(doc, abId(doc), 0).layers[l.id]!.opacity).toBe(0);
  });

  it('Ken Burns zooms inside the box through the crop', () => {
    const img = createImageLayer('ab', 'asset', box);
    let doc = docWith([img]);
    doc = produce(doc, (d) => {
      applyPreset(d, img.id, 'kenBurns', { duration: 1000, zoom: 2, easing: 'linear' });
    });
    const out = animateDocument(doc, abId(doc), 1000).layers[img.id] as ImageLayer;
    expect(out.transform).toEqual(doc.layers[img.id]!.transform);
    expect(out.crop.x).toBeCloseTo(0.25);
    expect(out.crop.y).toBeCloseTo(0.25);
    expect(out.crop.width).toBeCloseTo(0.5);
    expect(out.crop.height).toBeCloseTo(0.5);
  });

  it('group motion moves descendants about the group center', () => {
    const a = createShapeLayer('ab', 'rect', { x: 0, y: 0, width: 100, height: 100 });
    const b = createShapeLayer('ab', 'rect', { x: 200, y: 0, width: 100, height: 100 });
    const g = withAnim(
      createGroupLayer('ab', [], { x: 0, y: 0, width: 300, height: 100 }),
      hold({ dx: 50, scale: 2 }),
    );
    const doc = docWith([g, a, b], { parents: { [a.id]: g.id, [b.id]: g.id } });
    const out = animateDocument(doc, abId(doc), 0);
    // Pivot (150, 50): a center (50,50) -> 150 + (-100 * 2) + 50 = 0 => box x -100, width 200.
    expect(out.layers[a.id]!.transform).toMatchObject({ x: -100, y: -50, width: 200, height: 200 });
    expect(out.layers[b.id]!.transform).toMatchObject({ x: 300, y: -50, width: 200, height: 200 });
  });

  it('group rotation rotates children positions and adds rotation', () => {
    const a = createShapeLayer('ab', 'rect', { x: 200, y: 40, width: 20, height: 20 });
    const g = withAnim(
      createGroupLayer('ab', [], { x: 0, y: 0, width: 100, height: 100 }),
      hold({ rotation: 90 }),
    );
    const doc = docWith([g, a], { parents: { [a.id]: g.id } });
    const t = animateDocument(doc, abId(doc), 0).layers[a.id]!.transform;
    // Child center (210, 50) rotated 90 deg about (50, 50) -> (50, 210).
    expect(t.x + t.width / 2).toBeCloseTo(50);
    expect(t.y + t.height / 2).toBeCloseTo(210);
    expect(t.rotation).toBe(90);
  });

  it('collage stagger: cells appear one by one', () => {
    const cells = [0, 1, 2].map((i) => ({
      ...createImageLayer('ab', `a${i}`, { x: i * 300, y: 0, width: 280, height: 280 }),
      role: COLLAGE_ROLE,
    }));
    let doc = docWith(cells);
    doc = produce(doc, (d) => {
      applyCollageStagger(d, abId(d), { stagger: 300, duration: 300, delay: 0 });
    });
    const visible = (t: number) =>
      cells.map((c) => animateDocument(doc, abId(doc), t).layers[c.id]!.opacity).map((o) => o > 0.99);
    expect(visible(0)).toEqual([false, false, false]);
    expect(visible(300)).toEqual([true, false, false]);
    expect(visible(600)).toEqual([true, true, false]);
    expect(visible(900)).toEqual([true, true, true]);
  });
});
