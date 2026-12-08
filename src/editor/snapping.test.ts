import { describe, expect, it } from 'vitest';
import { snapMove, snapResize } from './snapping';

const artboard = { x: 0, y: 0, width: 1000, height: 800 };

describe('snapMove', () => {
  it('snaps to artboard edges within the threshold', () => {
    const r = snapMove({ x: 4, y: 300, width: 100, height: 100 }, [artboard], 6);
    expect(r.dx).toBe(-4);
    expect(r.dy).toBe(0);
    const g = r.guides.find((x) => x.axis === 'x');
    expect(g?.pos).toBe(0);
  });

  it('snaps centers to the artboard center', () => {
    const r = snapMove({ x: 447, y: 347, width: 100, height: 100 }, [artboard], 6);
    expect(r.dx).toBe(3);
    expect(r.dy).toBe(3);
    expect(r.guides.some((g) => g.axis === 'x' && g.pos === 500)).toBe(true);
    expect(r.guides.some((g) => g.axis === 'y' && g.pos === 400)).toBe(true);
  });

  it('does not snap beyond the threshold', () => {
    const r = snapMove({ x: 20, y: 120, width: 100, height: 100 }, [artboard], 6);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [] });
  });

  it('snaps to other layers and picks the closest line', () => {
    const other = { x: 300, y: 300, width: 100, height: 100 };
    // Left edge 2px right of the other's right edge (400), right edge 9px from 500 (artboard center).
    const r = snapMove({ x: 402, y: 50, width: 107, height: 30 }, [artboard, other], 6);
    expect(r.dx).toBe(-2);
    const g = r.guides.find((x) => x.axis === 'x' && x.pos === 400)!;
    expect(g.from).toBe(50);
    expect(g.to).toBe(400);
  });
});

describe('snapResize', () => {
  it('snaps only moving edges', () => {
    const other = { x: 300, y: 300, width: 100, height: 100 };
    const r = snapResize({ x: 100, y: 100, width: 196, height: 50 }, { right: true }, [artboard, other], 6);
    expect(r.box).toEqual({ x: 100, y: 100, width: 200, height: 50 });
    expect(r.guides).toHaveLength(1);
    expect(r.guides[0]!.pos).toBe(300);
    const n = snapResize({ x: 3, y: 100, width: 196, height: 50 }, { right: true }, [artboard], 6);
    expect(n.box.x).toBe(3); // left edge is not moving
  });
});
