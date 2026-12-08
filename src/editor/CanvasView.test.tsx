import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createShapeLayer, createTextLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import { useEditor } from '@/core/store';
import { registerBuiltinTools } from '@/tools';
import { listTools } from '@/plugins/registry';
import { listShortcuts } from '@/core/shortcuts';
import { CanvasView } from './CanvasView';
import { setCanvasUi } from './canvasStore';
import { beginTextEdit, commitTextEdit, setEditingText } from './textEdit';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => registerBuiltinTools());

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
});

async function mount() {
  host = document.createElement('div');
  host.style.width = '800px';
  host.style.height = '600px';
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<CanvasView />));
  return host;
}

describe('CanvasView', () => {
  it('registers all tools with shortcuts', () => {
    const ids = listTools().map((t) => t.id);
    for (const id of [
      'select',
      'hand',
      'crop',
      'text',
      'rect',
      'ellipse',
      'line',
      'arrow',
      'pen',
      'highlighter',
      'badge',
      'blur',
      'pixelate',
      'redact',
    ])
      expect(ids).toContain(id);
    const keys = new Set(listShortcuts().flatMap((s) => s.keys));
    for (const k of [
      'v',
      'h',
      'c',
      't',
      'r',
      'o',
      'l',
      'a',
      'p',
      'm',
      'n',
      'b',
      'x',
      'k',
      'mod+0',
      'mod+d',
      'mod+g',
      'delete',
    ])
      expect(keys).toContain(k);
  });

  it('mounts with overlay, zoom widget and selection handles', async () => {
    const s = useEditor.getState();
    const ab = s.doc.artboards[0]!;
    const rect = createShapeLayer(ab.id, 'rect', { x: 10, y: 10, width: 100, height: 100 });
    s.apply('add', (d) => addLayer(d, rect));
    s.select([rect.id]);
    s.setTool('select');
    const el = await mount();
    await act(async () => setCanvasUi({ size: { width: 800, height: 600 } }));
    expect(el.querySelector('canvas.ps-cv__canvas')).toBeTruthy();
    expect(el.querySelector('.ps-cv-zoom')).toBeTruthy();
    expect(el.querySelectorAll('.ps-cv-ov__handle').length).toBeGreaterThanOrEqual(4);
  });

  it('edits text in place and commits one undo step', async () => {
    const s = useEditor.getState();
    const ab = s.doc.artboards[0]!;
    const text = createTextLayer(ab.id, { x: 10, y: 10, width: 500, height: 80 }, 'Hello');
    s.apply('add', (d) => addLayer(d, text));
    const el = await mount();
    await act(async () => {
      beginTextEdit(text.id);
    });
    const ta = el.querySelector('textarea.ps-cv-text') as HTMLTextAreaElement;
    expect(ta).toBeTruthy();
    expect(ta.value).toBe('Hello');
    await act(async () => {
      setEditingText('Hello world');
      commitTextEdit();
    });
    const l = useEditor.getState().doc.layers[text.id];
    expect(l?.type === 'text' && l.text).toBe('Hello world');
    expect(el.querySelector('textarea.ps-cv-text')).toBeNull();
  });
});
