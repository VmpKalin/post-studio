import { describe, expect, it } from 'vitest';
import { alignDeltas, distributeDeltas, mapRect } from './align';

const ab = { x: 0, y: 0, width: 1000, height: 500 };

describe('alignDeltas', () => {
  const r = { x: 100, y: 50, width: 200, height: 100 };
  it('aligns horizontally', () => {
    expect(alignDeltas([r], ab, 'left')).toEqual([{ dx: -100, dy: 0 }]);
    expect(alignDeltas([r], ab, 'center')).toEqual([{ dx: 300, dy: 0 }]);
    expect(alignDeltas([r], ab, 'right')).toEqual([{ dx: 700, dy: 0 }]);
  });
  it('aligns vertically', () => {
    expect(alignDeltas([r], ab, 'top')).toEqual([{ dx: 0, dy: -50 }]);
    expect(alignDeltas([r], ab, 'middle')).toEqual([{ dx: 0, dy: 150 }]);
    expect(alignDeltas([r], ab, 'bottom')).toEqual([{ dx: 0, dy: 350 }]);
  });
});

describe('distributeDeltas', () => {
  it('keeps ends and equalizes gaps', () => {
    const rects = [
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 90, y: 0, width: 10, height: 10 },
      { x: 20, y: 0, width: 20, height: 10 },
    ];
    const d = distributeDeltas(rects, 'x');
    expect(d[0]).toEqual({ dx: 0, dy: 0 });
    expect(d[1]).toEqual({ dx: 0, dy: 0 });
    // span 100, sizes 40, gap 30 -> middle at 40
    expect(d[2]).toEqual({ dx: 20, dy: 0 });
  });
  it('does nothing for two rects', () => {
    expect(distributeDeltas([ab, ab], 'y')).toEqual([
      { dx: 0, dy: 0 },
      { dx: 0, dy: 0 },
    ]);
  });
});

describe('mapRect', () => {
  it('scales a child with its group box', () => {
    const from = { x: 0, y: 0, width: 100, height: 100 };
    const to = { x: 10, y: 10, width: 200, height: 50 };
    expect(mapRect({ x: 50, y: 50, width: 10, height: 10 }, from, to)).toEqual({
      x: 110,
      y: 35,
      width: 20,
      height: 5,
    });
  });
});
