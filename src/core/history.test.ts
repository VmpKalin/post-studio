import { describe, expect, it } from 'vitest';
import { createDocument, createShapeLayer, createTextLayer } from './doc';
import { History, makeCommand, PatchCommand } from './history';
import { addLayer, updateLayer } from './ops';
import type { PostDocument, TextLayer } from './types';

function setup() {
  const doc = createDocument({ name: 'Test' });
  const ab = doc.artboards[0]!.id;
  return { doc, ab, history: new History() };
}

function run(
  h: History,
  doc: PostDocument,
  label: string,
  recipe: Parameters<typeof makeCommand>[2],
  mergeKey?: string,
) {
  const res = makeCommand(doc, label, recipe, mergeKey);
  if (!res) return doc;
  h.push(res.command);
  return res.next;
}

describe('History', () => {
  it('undoes and redoes a command', () => {
    const { doc, ab, history } = setup();
    const layer = createTextLayer(ab, { x: 0, y: 0, width: 100, height: 50 }, 'Hello');
    const d1 = run(history, doc, 'add', (d) => addLayer(d, layer));
    expect(Object.keys(d1.layers)).toHaveLength(1);
    expect(d1.artboards[0]!.children).toEqual([layer.id]);

    const d0 = history.undo(d1);
    expect(Object.keys(d0.layers)).toHaveLength(0);
    expect(d0.artboards[0]!.children).toEqual([]);
    expect(history.canRedo).toBe(true);

    const d2 = history.redo(d0);
    expect(d2.layers[layer.id]).toEqual(d1.layers[layer.id]);
  });

  it('does not record no-op changes', () => {
    const { doc } = setup();
    expect(makeCommand(doc, 'noop', () => {})).toBeNull();
  });

  it('clears the redo stack on a new command', () => {
    const { doc, ab, history } = setup();
    const l = createShapeLayer(ab, 'rect', { x: 0, y: 0, width: 10, height: 10 });
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    d = run(history, d, 'move', (x) => updateLayer(x, l.id, { opacity: 0.5 }));
    d = history.undo(d);
    expect(history.canRedo).toBe(true);
    run(history, d, 'other', (x) => updateLayer(x, l.id, { opacity: 0.2 }));
    expect(history.canRedo).toBe(false);
  });

  it('merges commands with the same mergeKey inside the window', () => {
    const { doc, ab, history } = setup();
    const l = createShapeLayer(ab, 'rect', { x: 0, y: 0, width: 10, height: 10 });
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    for (let i = 1; i <= 5; i++) {
      d = run(
        history,
        d,
        'drag',
        (x) => {
          x.layers[l.id]!.transform.x = i * 10;
        },
        `drag:${l.id}`,
      );
    }
    expect(history.past).toHaveLength(2);
    expect(d.layers[l.id]!.transform.x).toBe(50);
    d = history.undo(d);
    expect(d.layers[l.id]!.transform.x).toBe(0);
  });

  it('seal() stops merging', () => {
    const { doc, ab, history } = setup();
    const l = createShapeLayer(ab, 'rect', { x: 0, y: 0, width: 10, height: 10 });
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    d = run(history, d, 'drag', (x) => void (x.layers[l.id]!.transform.x = 5), 'k');
    history.seal();
    run(history, d, 'drag', (x) => void (x.layers[l.id]!.transform.x = 9), 'k');
    expect(history.past).toHaveLength(3);
  });

  it('caps memory by dropping the oldest entries', () => {
    const { doc, ab } = setup();
    const history = new History({ maxBytes: 4000 });
    const l = createTextLayer(ab, { x: 0, y: 0, width: 10, height: 10 }, 'x');
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    for (let i = 0; i < 50; i++) {
      d = run(history, d, `edit ${i}`, (x) => updateLayer<TextLayer>(x, l.id, { text: 'y'.repeat(100 + i) }));
    }
    expect(history.totalBytes).toBeLessThanOrEqual(4000 + history.past[history.past.length - 1]!.size);
    expect(history.past.length).toBeLessThan(51);
    expect(history.past[history.past.length - 1]!.label).toBe('edit 49');
  });

  it('serializes and restores, then still undoes correctly', () => {
    const { doc, ab, history } = setup();
    const l = createTextLayer(ab, { x: 0, y: 0, width: 10, height: 10 }, 'a');
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    d = run(history, d, 'edit', (x) => updateLayer<TextLayer>(x, l.id, { text: 'b' }));
    const json = JSON.parse(JSON.stringify(history.toJSON()));
    const restored = History.fromJSON(json);
    expect(restored.past).toHaveLength(2);
    expect(restored.past[0]).toBeInstanceOf(PatchCommand);
    d = restored.undo(d);
    expect((d.layers[l.id] as TextLayer).text).toBe('a');
    d = restored.undo(d);
    expect(d.layers[l.id]).toBeUndefined();
    d = restored.redo(restored.redo(d));
    expect((d.layers[l.id] as TextLayer).text).toBe('b');
  });
});

describe('gesture merge keys', () => {
  it('always merge until sealed, regardless of time gaps', () => {
    const { doc, ab } = setup();
    const history = new History({ mergeWindowMs: 10 });
    const l = createShapeLayer(ab, 'rect', { x: 0, y: 0, width: 10, height: 10 });
    let d = run(history, doc, 'add', (x) => addLayer(x, l));
    const r1 = makeCommand(d, 'drag', (x) => void (x.layers[l.id]!.transform.x = 5), 'gesture:1')!;
    history.push(r1.command);
    d = r1.next;
    const r2 = makeCommand(d, 'drag', (x) => void (x.layers[l.id]!.transform.x = 9), 'gesture:1')!;
    r2.command.ts = r1.command.ts + 5000;
    history.push(r2.command);
    expect(history.past).toHaveLength(2);
  });
});
