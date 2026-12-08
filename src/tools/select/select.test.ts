import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, createShapeLayer } from '@/core/doc';
import { useEditor } from '@/core/store';
import type { Point, ShapeLayer } from '@/core/types';
import type { ToolPointerEvent } from '@/plugins/registry';
import { toolContext } from '@/editor/context';
import { selectTool } from './index';

function ev(point: Point, o: Partial<ToolPointerEvent> = {}): ToolPointerEvent {
  const v = useEditor.getState().viewport;
  return {
    point,
    screen: { x: point.x * v.zoom + v.panX, y: point.y * v.zoom + v.panY },
    button: 0,
    shiftKey: false,
    altKey: false,
    modKey: false,
    pressure: 0.5,
    pointerType: 'mouse',
    native: { buttons: 1 } as PointerEvent,
    ...o,
  };
}

let rect: ShapeLayer;

beforeEach(() => {
  const doc = createDocument();
  const ab = doc.artboards[0]!;
  rect = createShapeLayer(
    ab.id,
    'rect',
    { x: 100, y: 100, width: 200, height: 100 },
    {
      fill: { type: 'solid', color: '#000' },
    },
  );
  doc.layers[rect.id] = rect;
  ab.children.push(rect.id);
  const s = useEditor.getState();
  s.load(doc);
  s.setViewport({ zoom: 1, panX: 0, panY: 0 });
  s.setUi({ snapping: false });
  s.setTool('select');
});

describe('select tool', () => {
  it('selects and moves a layer as one undo step', () => {
    selectTool.onPointerDown!(ev({ x: 150, y: 150 }), toolContext);
    expect(useEditor.getState().selection).toEqual([rect.id]);
    selectTool.onPointerMove!(ev({ x: 160, y: 160 }), toolContext);
    selectTool.onPointerUp!(ev({ x: 170, y: 155 }), toolContext);
    const t = useEditor.getState().doc.layers[rect.id]!.transform;
    expect(t.x).toBe(120);
    expect(t.y).toBe(105);
    useEditor.getState().undo();
    expect(useEditor.getState().doc.layers[rect.id]!.transform.x).toBe(100);
    expect(useEditor.getState().history.canUndo).toBe(false);
  });

  it('resizes from a corner handle', () => {
    useEditor.getState().select([rect.id]);
    selectTool.onPointerDown!(ev({ x: 300, y: 200 }), toolContext);
    selectTool.onPointerUp!(ev({ x: 350, y: 220 }), toolContext);
    const t = useEditor.getState().doc.layers[rect.id]!.transform;
    expect(t).toMatchObject({ x: 100, y: 100, width: 250, height: 120 });
  });

  it('alt-drag duplicates', () => {
    selectTool.onPointerDown!(ev({ x: 150, y: 150 }, { altKey: true }), toolContext);
    selectTool.onPointerUp!(ev({ x: 200, y: 150 }, { altKey: true }), toolContext);
    const s = useEditor.getState();
    expect(Object.keys(s.doc.layers)).toHaveLength(2);
    expect(s.selection).not.toContain(rect.id);
    expect(s.doc.layers[rect.id]!.transform.x).toBe(100);
    expect(s.doc.layers[s.selection[0]!]!.transform.x).toBe(150);
    s.undo();
    expect(Object.keys(useEditor.getState().doc.layers)).toHaveLength(1);
  });

  it('marquee selects and clicking empty space clears', () => {
    selectTool.onPointerDown!(ev({ x: 10, y: 10 }), toolContext);
    selectTool.onPointerMove!(ev({ x: 400, y: 400 }), toolContext);
    selectTool.onPointerUp!(ev({ x: 400, y: 400 }), toolContext);
    expect(useEditor.getState().selection).toEqual([rect.id]);
    selectTool.onPointerDown!(ev({ x: 700, y: 700 }), toolContext);
    selectTool.onPointerUp!(ev({ x: 700, y: 700 }), toolContext);
    expect(useEditor.getState().selection).toEqual([]);
  });
});
