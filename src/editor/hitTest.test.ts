import { describe, expect, it } from 'vitest';
import { createDocument, createGroupLayer, createShapeLayer } from '@/core/doc';
import type { PostDocument, ShapeLayer } from '@/core/types';
import { hitPath, hitTest, layersInRect, resolveHitPath } from './hitTest';

function filledRect(ab: string, x: number, y: number, w: number, h: number): ShapeLayer {
  return createShapeLayer(
    ab,
    'rect',
    { x, y, width: w, height: h },
    { fill: { type: 'solid', color: '#000' } },
  );
}

function scene() {
  const doc: PostDocument = createDocument();
  const ab = doc.artboards[0]!;
  const a = filledRect(ab.id, 0, 0, 100, 100);
  const b = filledRect(ab.id, 50, 50, 100, 100);
  const c = filledRect(ab.id, 300, 300, 50, 50);
  const g = createGroupLayer(ab.id, [b.id, c.id], { x: 50, y: 50, width: 300, height: 300 });
  b.parentId = g.id;
  c.parentId = g.id;
  doc.layers = { [a.id]: a, [b.id]: b, [c.id]: c, [g.id]: g };
  ab.children = [a.id, g.id];
  return { doc, ab, a, b, c, g };
}

describe('hitTest', () => {
  it('returns the topmost layer and resolves group members to the group', () => {
    const { doc, ab, a, b, g } = scene();
    expect(hitTest(doc, ab.id, { x: 75, y: 75 }, { tolerance: 0 })).toBe(g.id);
    expect(hitTest(doc, ab.id, { x: 75, y: 75 }, { tolerance: 0, deep: true })).toBe(b.id);
    expect(hitTest(doc, ab.id, { x: 10, y: 10 }, { tolerance: 0 })).toBe(a.id);
    expect(hitTest(doc, ab.id, { x: 200, y: 20 }, { tolerance: 0 })).toBeNull();
  });

  it('resolves to children of an entered group', () => {
    const { doc, ab, c, g } = scene();
    const path = hitPath(doc, ab.id, { x: 310, y: 310 }, { tolerance: 0 })!;
    expect(path).toEqual([g.id, c.id]);
    expect(resolveHitPath(path, { enteredGroupId: g.id })).toBe(c.id);
  });

  it('skips hidden and locked layers', () => {
    const { doc, ab, a, b } = scene();
    b.locked = true;
    expect(hitTest(doc, ab.id, { x: 75, y: 75 }, { tolerance: 0 })).toBe(a.id);
    expect(hitTest(doc, ab.id, { x: 75, y: 75 }, { tolerance: 0, includeLocked: true, deep: true })).toBe(
      b.id,
    );
    a.visible = false;
    expect(hitTest(doc, ab.id, { x: 75, y: 75 }, { tolerance: 0 })).toBeNull();
    a.visible = true;
    expect(hitTest(doc, ab.id, { x: 10, y: 10 }, { tolerance: 0, hidden: new Set([a.id]) })).toBeNull();
  });

  it('finds layers in a marquee rect', () => {
    const { doc, ab, a, b, g } = scene();
    expect(layersInRect(doc, ab.id, { x: 0, y: 0, width: 20, height: 20 })).toEqual([a.id]);
    expect(layersInRect(doc, ab.id, { x: 0, y: 0, width: 400, height: 400 })).toEqual([a.id, g.id]);
    expect(layersInRect(doc, ab.id, { x: 60, y: 60, width: 10, height: 10 }, { containerId: g.id })).toEqual([
      b.id,
    ]);
  });
});
