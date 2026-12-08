import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocument, createImageLayer } from '@/core/doc';
import { useEditor } from '@/core/store';
import type { EffectLayer } from '@/core/types';
import type { OcrWord } from '@/smart/redact/detectors';

// No network and no ML in tests: consent, OCR, faces, decoding and rendering are mocked.
const consent = vi.hoisted(() => ({ ok: true }));
vi.mock('@/smart/ml/models', () => ({
  ensureModelConsent: vi.fn(() => Promise.resolve(consent.ok)),
  hasModelConsent: () => consent.ok,
}));

const words: OcrWord[] = [
  {
    text: 'OPENAI_API_KEY=sk-proj-Q8rT2vX9mK4pL7nB3wY6zA1cD5eF0gH2',
    box: { x: 20, y: 20, width: 600, height: 24 },
    line: 0,
    confidence: 92,
  },
  { text: 'mail:', box: { x: 20, y: 60, width: 50, height: 24 }, line: 1, confidence: 92 },
  { text: 'olena@example.com', box: { x: 80, y: 60, width: 200, height: 24 }, line: 1, confidence: 92 },
];
vi.mock('@/smart/ml/ocr', () => ({
  OCR_MODEL: { id: 'ocr', labelKey: 'x', bytes: 1 },
  chooseOcrScale: () => 1,
  prepareOcrImage: (_s: unknown, _x: number, _y: number, w: number, h: number) => ({
    canvas: { width: w, height: h },
    width: w,
    height: h,
    inverted: false,
  }),
  recognizeWords: vi.fn((_img: unknown, progress?: (p: { phase: string; progress: number }) => void) => {
    progress?.({ phase: 'reading', progress: 0.5 });
    return Promise.resolve(words);
  }),
  stopOcr: vi.fn(),
}));
vi.mock('@/smart/ml/faces', () => ({
  FACE_MODEL: { id: 'faces', labelKey: 'x', bytes: 1 },
  detectFaces: vi.fn(() => Promise.resolve([{ x: 0.7, y: 0.5, width: 0.1, height: 0.2, score: 0.9 }])),
}));
vi.mock('@/core/assets', async (orig) => ({
  ...(await orig<typeof import('@/core/assets')>()),
  loadFull: () => Promise.resolve({ width: 2000, height: 1000 }),
  releaseFull: () => {},
}));
vi.mock('@/render', () => ({
  renderToCanvas: () => Promise.resolve({ width: 1080, height: 1080 }),
}));

const { startAssistant, applyAccepted, endSession, errorKeyFor, hitSuggestion } = await import('./run');
const { ar, setAllStatus, setPrefs } = await import('./state');
const { ModelConsentError } = await import('@/smart/ml/vision');

function loadDocWithImage() {
  const doc = createDocument();
  const ab = doc.artboards[0]!;
  const img = createImageLayer(ab.id, 'asset1', { x: 40, y: 40, width: 1000, height: 500 });
  doc.layers[img.id] = img;
  ab.children.push(img.id);
  doc.assets.asset1 = {
    id: 'asset1',
    name: 'shot.png',
    mime: 'image/png',
    width: 2000,
    height: 1000,
    bytes: 1,
  };
  useEditor.getState().load(doc);
  useEditor.getState().select([img.id]);
  return img;
}

describe('auto-redact flow', () => {
  beforeEach(() => {
    consent.ok = true;
    endSession();
    setPrefs({ text: true, faces: true, names: false, textStyle: 'redact', faceStyle: 'blur' });
  });

  it('scans the selected image and lists text and face suggestions', async () => {
    const img = loadDocWithImage();
    await startAssistant();
    const st = ar();
    expect(st.phase).toBe('done');
    expect(st.target).toEqual({ artboardId: img.artboardId, layerId: img.id });
    expect(st.suggestions.map((s) => s.kind).sort()).toEqual(['email', 'face', 'secret']);
    expect(useEditor.getState().activeToolId).toBe('autoredact');
    const face = st.suggestions.find((s) => s.kind === 'face')!;
    const c = { x: face.box.x + face.box.width / 2, y: face.box.y + face.box.height / 2 };
    expect(hitSuggestion(c)?.id).toBe(face.id);
  });

  it('applies accepted suggestions as one undo step and returns to select', async () => {
    loadDocWithImage();
    await startAssistant();
    setAllStatus('accepted');
    const before = useEditor.getState().doc.artboards[0]!.children.length;
    applyAccepted();
    const s = useEditor.getState();
    const ids = s.doc.artboards[0]!.children.slice(1);
    expect(ids).toHaveLength(3);
    const kinds = ids.map((id) => (s.doc.layers[id] as EffectLayer).kind).sort();
    expect(kinds).toEqual(['blur', 'redact', 'redact']);
    expect(s.activeToolId).toBe('select');
    expect(ar().phase).toBe('idle');
    s.undo();
    expect(useEditor.getState().doc.artboards[0]!.children).toHaveLength(before);
  });

  it('reports a plain error when the download is declined', async () => {
    loadDocWithImage();
    consent.ok = false;
    await startAssistant();
    expect(ar().phase).toBe('error');
    expect(ar().errorKey).toBe('autoredact.errors.declined');
  });

  it('maps failures to plain messages', () => {
    expect(errorKeyFor(new ModelConsentError('x'))).toBe('autoredact.errors.declined');
    expect(errorKeyFor(new TypeError('Failed to fetch'))).toBe('autoredact.errors.network');
    expect(errorKeyFor(new Error('WebAssembly.instantiate(): out of memory'))).toBe(
      'autoredact.errors.unsupported',
    );
    expect(errorKeyFor(new Error('boom'))).toBe('autoredact.errors.generic');
  });
});
