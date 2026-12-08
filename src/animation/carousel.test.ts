import { describe, expect, it } from 'vitest';
import { produce } from 'immer';
import { createArtboard, createShapeLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import { carouselFrame, carouselPlan, carouselPreviewDoc } from './carousel';
import { docWith } from './testDoc';

function threeSlides() {
  let doc = docWith([]);
  doc = produce(doc, (d) => {
    d.artboards[0]!.timeline = { duration: 2000, fps: 30, loop: true };
    const b = createArtboard('ig-square', 'B', { width: 500, height: 500 });
    const c = createArtboard('ig-square', 'C', { width: 1000, height: 1000 });
    d.artboards.push(b, c);
    addLayer(d, createShapeLayer(b.id, 'rect', { x: 0, y: 0, width: 100, height: 100 }));
  });
  return doc;
}

describe('carousel', () => {
  it('lays out slots that overlap by the transition', () => {
    const doc = threeSlides();
    const plan = carouselPlan(doc, { transitionMs: 500, easing: 'linear', defaultSlideMs: 3000 });
    expect(plan.slots.map((s) => [s.start, s.duration])).toEqual([
      [0, 2000],
      [1500, 3000],
      [4000, 3000],
    ]);
    expect(plan.total).toBe(7000);
  });

  it('caps the transition at half of the shortest slide', () => {
    const doc = threeSlides();
    expect(
      carouselPlan(doc, { transitionMs: 5000, easing: 'linear', defaultSlideMs: 3000 }).transitionMs,
    ).toBe(1000);
  });

  it('shows one slide, or two sliding during a transition', () => {
    const doc = threeSlides();
    const plan = carouselPlan(doc, { transitionMs: 500, easing: 'linear', defaultSlideMs: 3000 });
    expect(carouselFrame(plan, 1000)).toEqual([
      { artboardId: doc.artboards[0]!.id, localT: 1000, offset: 0 },
    ]);
    const mid = carouselFrame(plan, 1750);
    expect(mid).toHaveLength(2);
    expect(mid[0]).toMatchObject({ artboardId: doc.artboards[0]!.id, localT: 1750, offset: -0.5 });
    expect(mid[1]).toMatchObject({ artboardId: doc.artboards[1]!.id, localT: 250, offset: 0.5 });
    expect(carouselFrame(plan, 99_999)).toEqual([
      { artboardId: doc.artboards[2]!.id, localT: 3000, offset: 0 },
    ]);
  });

  it('preview doc places slides side by side in the active artboard, scaled to its width', () => {
    const doc = threeSlides();
    const plan = carouselPlan(doc, { transitionMs: 500, easing: 'linear', defaultSlideMs: 3000 });
    const view = doc.artboards[0]!.id;
    const out = carouselPreviewDoc(doc, view, plan, 1750);
    const ab = out.artboards[0]!;
    expect(ab.children).toHaveLength(3); // bg A, bg B, rect of B
    const rectId = doc.artboards[1]!.children[0]!;
    // Slide B (500 px wide) scaled x2 into the 1000 px view, offset +0.5 * 1000.
    expect(out.layers[rectId]!.transform).toMatchObject({ x: 500, y: 0, width: 200, height: 200 });
    expect(doc.layers[rectId]!.transform.x).toBe(0);
  });
});
