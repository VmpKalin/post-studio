import { produce } from 'immer';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDocument, createGroupLayer, createImageLayer } from '@/core/doc';
import { useEditor } from '@/core/store';
import type { EffectLayer, PostDocument } from '@/core/types';
import type { RedactBox } from './geometry';
import {
  AUTOREDACT_ROLE,
  buildRedactLayers,
  dropCovered,
  effectAmount,
  facesToSuggestions,
  findingsToSuggestions,
  insertRedactLayers,
  maskText,
  mergeSuggestions,
  type Suggestion,
} from './suggestions';

const box = (x: number, y: number, w: number, h: number, rotation = 0): RedactBox => ({
  x,
  y,
  width: w,
  height: h,
  rotation,
});

let n = 0;
const sug = (kind: Suggestion['kind'], b: RedactBox, patch: Partial<Suggestion> = {}): Suggestion => ({
  id: `t${++n}`,
  kind,
  text: kind === 'face' ? '' : `${kind}-text`,
  box: b,
  confidence: 0.9,
  status: 'pending',
  ...patch,
});

describe('findingsToSuggestions', () => {
  it('clips boxes to the analyzed image and drops ones fully outside', () => {
    const frame = {
      transform: { x: 0, y: 0, width: 100, height: 100, rotation: 0, flipX: false, flipY: false },
      width: 200,
      height: 200,
    };
    const out = findingsToSuggestions(
      [
        {
          id: 'a',
          kind: 'email',
          text: 'a@b.co',
          box: { x: -10, y: 10, width: 50, height: 20 },
          confidence: 0.9,
        },
        {
          id: 'b',
          kind: 'ip',
          text: '1.2.3.4',
          box: { x: 300, y: 10, width: 50, height: 20 },
          confidence: 0.6,
        },
      ],
      frame,
    );
    expect(out).toHaveLength(1);
    const b = out[0]!.box;
    for (const [k, v] of Object.entries(box(0, 5, 20, 10))) expect(b[k as keyof RedactBox]).toBeCloseTo(v, 9);
    expect(out[0]!.status).toBe('pending');
  });
});

describe('facesToSuggestions', () => {
  const layer = {
    transform: { x: 0, y: 0, width: 1000, height: 1000, rotation: 0, flipX: false, flipY: false },
    crop: { x: 0, y: 0, width: 1, height: 1 },
  };

  it('pads faces so hair and chin are covered', () => {
    const [s] = facesToSuggestions([{ x: 0.4, y: 0.4, width: 0.2, height: 0.2, score: 0.9 }], layer);
    expect(s!.kind).toBe('face');
    expect(s!.box.width).toBeGreaterThan(200);
    expect(s!.box.height).toBeGreaterThan(s!.box.width);
    expect(s!.confidence).toBe(0.9);
  });

  it('drops faces mostly cut off by the crop', () => {
    const cropped = { ...layer, crop: { x: 0, y: 0, width: 0.5, height: 1 } };
    expect(facesToSuggestions([{ x: 0.48, y: 0.4, width: 0.2, height: 0.2, score: 0.9 }], cropped)).toEqual(
      [],
    );
  });
});

describe('mergeSuggestions', () => {
  it('unions overlapping boxes of the same kind', () => {
    const out = mergeSuggestions([sug('secret', box(0, 0, 100, 20)), sug('secret', box(10, 0, 100, 20))]);
    expect(out).toHaveLength(1);
    expect(out[0]!.box).toEqual(box(0, 0, 110, 20));
  });

  it('drops a less important finding inside a more important one', () => {
    const out = mergeSuggestions([sug('name', box(10, 0, 50, 20)), sug('secret', box(0, 0, 200, 20))]);
    expect(out.map((s) => s.kind)).toEqual(['secret']);
  });

  it('keeps separate findings and sorts them in reading order', () => {
    const out = mergeSuggestions([
      sug('phone', box(300, 100, 80, 20)),
      sug('email', box(10, 102, 80, 20)),
      sug('face', box(0, 0, 50, 50)),
    ]);
    expect(out.map((s) => s.kind)).toEqual(['face', 'email', 'phone']);
  });
});

describe('dropCovered / maskText / effectAmount', () => {
  it('removes suggestions already under an effect layer', () => {
    const list = [sug('email', box(10, 10, 50, 10)), sug('ip', box(200, 10, 50, 10))];
    expect(dropCovered(list, [box(0, 0, 100, 100)]).map((s) => s.kind)).toEqual(['ip']);
  });

  it('masks secrets but shows emails', () => {
    expect(maskText('secret', 'sk-proj-abcdefghijklmnop12')).toBe('sk-p...12');
    expect(maskText('card', '4111 1111 1111 1111')).toBe('4111...11');
    expect(maskText('email', 'olena@example.com')).toBe('olena@example.com');
  });

  it('scales blur and pixel size with the box', () => {
    expect(effectAmount('blur', true, box(0, 0, 400, 500))).toBe(72);
    expect(effectAmount('pixelate', false, box(0, 0, 200, 15))).toBe(6);
    expect(effectAmount('redact', false, box(0, 0, 200, 15))).toBe(0);
  });
});

describe('accept: building and inserting redaction layers', () => {
  function setup(inGroup = false) {
    const doc: PostDocument = createDocument();
    const ab = doc.artboards[0]!;
    const img = createImageLayer(ab.id, 'asset1', { x: 0, y: 0, width: 500, height: 500 });
    const top = createImageLayer(ab.id, 'asset2', { x: 600, y: 0, width: 100, height: 100 });
    doc.layers[img.id] = img;
    doc.layers[top.id] = top;
    if (inGroup) {
      const g = createGroupLayer(ab.id, [img.id], { x: 0, y: 0, width: 500, height: 500 });
      doc.layers[g.id] = g;
      doc.layers[img.id] = { ...img, parentId: g.id };
      ab.children.push(g.id, top.id);
      return { doc, ab, img, top, group: g };
    }
    ab.children.push(img.id, top.id);
    return { doc, ab, img, top, group: null };
  }

  const accepted = [
    sug('secret', box(10, 10, 200, 20), { status: 'accepted' }),
    sug('face', box(100, 100, 80, 100, 15), { status: 'accepted' }),
  ];

  it('uses the text style for text and the face style (ellipse) for faces', () => {
    const { ab } = setup();
    const layers = buildRedactLayers(accepted, { textStyle: 'redact', faceStyle: 'pixelate' }, ab.id);
    expect(layers.map((l) => l.kind)).toEqual(['redact', 'pixelate']);
    expect(layers[1]!.shape).toBe('ellipse');
    expect(layers[1]!.transform.rotation).toBe(15);
    expect(layers.every((l) => l.role === AUTOREDACT_ROLE && l.artboardId === ab.id)).toBe(true);
    expect(layers[0]!.name).toContain(':');
  });

  it('inserts right above the scanned image', () => {
    const { doc, ab, img, top } = setup();
    const layers = buildRedactLayers(accepted, { textStyle: 'redact', faceStyle: 'blur' }, ab.id);
    const next = produce(doc, (d) => insertRedactLayers(d, layers, img.id));
    expect(next.artboards[0]!.children).toEqual([img.id, layers[0]!.id, layers[1]!.id, top.id]);
    expect((next.layers[layers[1]!.id] as EffectLayer).kind).toBe('blur');
  });

  it('inserts inside the image group so masks and grouping still apply', () => {
    const { doc, ab, img, group } = setup(true);
    const layers = buildRedactLayers(accepted.slice(0, 1), { textStyle: 'redact', faceStyle: 'blur' }, ab.id);
    const next = produce(doc, (d) => insertRedactLayers(d, layers, img.id));
    const g = next.layers[group!.id];
    expect(g?.type === 'group' && g.children).toEqual([img.id, layers[0]!.id]);
    expect(next.layers[layers[0]!.id]!.parentId).toBe(group!.id);
  });

  it('goes on top of the artboard without an anchor', () => {
    const { doc, ab, img, top } = setup();
    const layers = buildRedactLayers(accepted, { textStyle: 'blur', faceStyle: 'blur' }, ab.id);
    const next = produce(doc, (d) => insertRedactLayers(d, layers, null));
    expect(next.artboards[0]!.children).toEqual([img.id, top.id, layers[0]!.id, layers[1]!.id]);
  });

  describe('as an editor command', () => {
    beforeEach(() => {
      const { doc } = setup();
      useEditor.getState().load(doc);
    });

    it('adds every accepted box in one undo step', () => {
      const s = useEditor.getState();
      const ab = s.doc.artboards[0]!;
      const anchor = ab.children[0]!;
      const before = ab.children.length;
      const layers = buildRedactLayers(accepted, { textStyle: 'redact', faceStyle: 'blur' }, ab.id);
      s.apply('Hide', (d) => insertRedactLayers(d, layers, anchor));
      expect(useEditor.getState().doc.artboards[0]!.children).toHaveLength(before + 2);
      useEditor.getState().undo();
      expect(useEditor.getState().doc.artboards[0]!.children).toHaveLength(before);
      expect(layers.every((l) => !useEditor.getState().doc.layers[l.id])).toBe(true);
    });
  });
});
