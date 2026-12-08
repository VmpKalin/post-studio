import { describe, expect, it, vi } from 'vitest';
import { createDocument, createEffectLayer, createGroupLayer, createImageLayer } from '@/core/doc';
import type { ImageLayer, PostDocument } from '@/core/types';
import type { OcrWord } from './detectors';
import { imageLayersFor, scan, type ScanDeps } from './scan';

/** Word boxes for monospace text, as OCR returns them for a terminal / code screenshot. */
function screenshotWords(lines: string[], charW = 9, lineH = 22, left = 16, top = 12): OcrWord[] {
  const out: OcrWord[] = [];
  lines.forEach((line, li) => {
    const re = /\S+/g;
    for (let m = re.exec(line); m; m = re.exec(line)) {
      out.push({
        text: m[0],
        box: { x: left + m.index * charW, y: top + li * lineH, width: m[0].length * charW, height: 16 },
        confidence: 90,
        line: li,
      });
    }
  });
  return out;
}

const TERMINAL = [
  '$ export OPENAI_API_KEY=sk-proj-Q8rT2vX9mK4pL7nB3wY6zA1cD5eF0gH2',
  '$ git remote add origin https://github.com/olena/app.git',
  "$ curl -H 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'",
  'GET https://api.example.com/v1/files?token=a8F3kQ9zL2mX7pR4 200 OK',
  'Redirect: https://app.example.com/callback?code=4f9Kx2Lq8Zt7&state=1',
  'DATABASE_URL=postgres://admin:S3cr3tPass@db.internal:5432/app',
  'Contact: olena.k@example.com, +380 67 123 45 67',
  'Listening on 10.24.8.17:8080',
  'Card 4111 1111 1111 1111 exp 12/29',
  'IBAN UA21 3223 1300 0002 6007 2335 6600 1',
  'commit 3f2a9c1e5b7d8f0a2c4e6b8d0f1a3c5e7b9d1f2a',
  "import { useState } from 'react';",
  'const [count, setCount] = useState(0);',
  'npm run build && npm test',
  'Released 2024-01-15, v1.2.3',
  'password: string;',
  'const apiKey = process.env.API_KEY;',
];
const FIRST_CLEAN_LINE = TERMINAL.indexOf('commit 3f2a9c1e5b7d8f0a2c4e6b8d0f1a3c5e7b9d1f2a');

function docWithImage(patch: Partial<ImageLayer> = {}): { doc: PostDocument; layer: ImageLayer } {
  const doc = createDocument();
  const ab = doc.artboards[0]!;
  const layer = {
    ...createImageLayer(ab.id, 'asset1', { x: 40, y: 60, width: 1000, height: 500 }),
    ...patch,
  };
  doc.layers[layer.id] = layer;
  ab.children.push(layer.id);
  doc.assets.asset1 = {
    id: 'asset1',
    name: 'shot.png',
    mime: 'image/png',
    width: 2000,
    height: 1000,
    bytes: 1,
  };
  return { doc, layer };
}

const noFaces: ScanDeps['detectFaces'] = () => Promise.resolve([]);

describe('scan: screenshot of a terminal', () => {
  it('finds keys, tokens, contacts, IPs, cards and IBANs but not plain code', async () => {
    const { doc, layer } = docWithImage();
    const words = screenshotWords(TERMINAL);
    const res = await scan(
      doc,
      { artboardId: layer.artboardId, layerId: layer.id },
      { text: true, faces: false, names: false },
      {
        readText: () =>
          Promise.resolve({ words, frame: { transform: layer.transform, width: 2000, height: 1000 } }),
        detectFaces: noFaces,
      },
    );
    const byKind = (k: string) => res.suggestions.filter((s) => s.kind === k).map((s) => s.text);
    expect(byKind('secret').some((s) => s.startsWith('sk-proj-'))).toBe(true);
    expect(byKind('secret').some((s) => s.startsWith('eyJ'))).toBe(true);
    expect(byKind('secret')).toContain('a8F3kQ9zL2mX7pR4');
    expect(byKind('secret')).toContain('S3cr3tPass');
    expect(byKind('url-token').some((s) => s.includes('code=4f9Kx2Lq8Zt7'))).toBe(true);
    expect(byKind('email')).toContain('olena.k@example.com');
    expect(byKind('phone').length).toBe(1);
    expect(byKind('ip').some((s) => s.startsWith('10.24.8.17'))).toBe(true);
    expect(byKind('card').length).toBe(1);
    expect(byKind('iban').length).toBe(1);
    // Commit ids, code, plain URLs, dates and versions produce nothing.
    // Line li starts at OCR y = 12 + li * 22; the layer halves OCR pixels and sits at y = 60.
    const lineOf = (s: { box: { y: number; height: number } }) =>
      Math.round(((s.box.y + s.box.height / 2 - 60) * 2 - 12 - 8) / 22);
    expect(res.suggestions.length).toBeGreaterThan(0);
    expect(res.suggestions.every((s) => lineOf(s) < FIRST_CLEAN_LINE)).toBe(true);
    expect(res.suggestions.some((s) => s.text.includes('github.com/olena'))).toBe(false);
    expect(res.facesFailed).toBe(false);
  });

  it('maps word boxes from OCR pixels into the layer on the artboard', async () => {
    const { doc, layer } = docWithImage();
    const words = screenshotWords(['mail me: a.b@example.com']);
    const res = await scan(
      doc,
      { artboardId: layer.artboardId, layerId: layer.id },
      { text: true, faces: false, names: false },
      {
        readText: () =>
          Promise.resolve({ words, frame: { transform: layer.transform, width: 2000, height: 1000 } }),
        detectFaces: noFaces,
      },
    );
    expect(res.suggestions).toHaveLength(1);
    const b = res.suggestions[0]!.box;
    // OCR image is 2000 px wide drawn into a 1000 px wide layer at x=40: everything halves.
    const word = words[2]!.box;
    expect(b.x).toBeCloseTo(40 + (word.x - 4) / 2, 5);
    expect(b.y).toBeCloseTo(60 + (word.y - 4) / 2, 5);
    expect(b.width).toBeCloseTo((word.width + 8) / 2, 5);
  });

  it('skips findings already covered by an effect layer', async () => {
    const { doc, layer } = docWithImage();
    const ab = doc.artboards[0]!;
    const cover = createEffectLayer(ab.id, 'redact', { x: 0, y: 0, width: 2000, height: 2000 });
    doc.layers[cover.id] = cover;
    ab.children.push(cover.id);
    const res = await scan(
      doc,
      { artboardId: ab.id, layerId: layer.id },
      { text: true, faces: false, names: false },
      {
        readText: () =>
          Promise.resolve({
            words: screenshotWords(['a.b@example.com']),
            frame: { transform: layer.transform, width: 2000, height: 1000 },
          }),
        detectFaces: noFaces,
      },
    );
    expect(res.suggestions).toEqual([]);
  });
});

describe('scan: faces', () => {
  it('maps faces through the crop and drops faces outside it', async () => {
    const { doc, layer } = docWithImage({ crop: { x: 0.5, y: 0, width: 0.5, height: 1 } });
    const detectFaces = vi.fn(() =>
      Promise.resolve([
        { x: 0.1, y: 0.1, width: 0.1, height: 0.2, score: 0.9 }, // cropped away
        { x: 0.7, y: 0.3, width: 0.1, height: 0.2, score: 0.8 },
      ]),
    );
    const res = await scan(
      doc,
      { artboardId: layer.artboardId, layerId: layer.id },
      { text: false, faces: true, names: false },
      { readText: () => Promise.resolve(null), detectFaces },
    );
    expect(detectFaces).toHaveBeenCalledWith('asset1');
    expect(res.suggestions).toHaveLength(1);
    const s = res.suggestions[0]!;
    expect(s.kind).toBe('face');
    // Face center x in crop space: (0.75 - 0.5) / 0.5 = 0.5 -> layer center x = 540.
    expect(s.box.x + s.box.width / 2).toBeCloseTo(540, 5);
    expect(s.box.width).toBeGreaterThan(0.2 * 1000);
  });

  it('scans every visible image of the artboard and reports failures without losing text', async () => {
    const { doc, layer } = docWithImage();
    const ab = doc.artboards[0]!;
    const hidden = createImageLayer(ab.id, 'asset2', { x: 0, y: 0, width: 100, height: 100 });
    const group = createGroupLayer(ab.id, [hidden.id], { x: 0, y: 0, width: 100, height: 100 });
    group.visible = false;
    doc.layers[group.id] = group;
    doc.layers[hidden.id] = { ...hidden, parentId: group.id };
    ab.children.push(group.id);
    expect(imageLayersFor(doc, { artboardId: ab.id, layerId: null }).map((l) => l.id)).toEqual([layer.id]);

    const res = await scan(
      doc,
      { artboardId: ab.id, layerId: null },
      { text: true, faces: true, names: false },
      {
        readText: () =>
          Promise.resolve({
            words: screenshotWords(['x@example.org']),
            frame: {
              transform: {
                x: 0,
                y: 0,
                width: ab.width,
                height: ab.height,
                rotation: 0,
                flipX: false,
                flipY: false,
              },
              width: ab.width,
              height: ab.height,
            },
          }),
        detectFaces: () => Promise.reject(new Error('webgl missing')),
      },
    );
    expect(res.facesFailed).toBe(true);
    expect(res.suggestions.map((s) => s.kind)).toEqual(['email']);
  });
});
