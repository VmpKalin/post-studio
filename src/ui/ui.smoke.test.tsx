import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createImageLayer, createShapeLayer, createTextLayer } from '@/core/doc';
import { addLayer } from '@/core/ops';
import { useEditor } from '@/core/store';
import { registerBuiltinFeatures } from '@/features';
import { TopBar } from './TopBar';
import { Toolbar } from './Toolbar';
import { Sidebar } from './Sidebar';
import { ArtboardStrip } from './ArtboardStrip';
import { Toasts } from './Toasts';
import ShortcutSheet from './dialogs/ShortcutSheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

async function mount(node: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(node));
  return host;
}

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
});

beforeAll(() => {
  registerBuiltinFeatures();
});

describe('UI smoke', () => {
  it('renders the shell pieces without crashing', async () => {
    const el = await mount(
      <>
        <TopBar />
        <Toolbar />
        <Sidebar />
        <ArtboardStrip />
        <Toasts />
      </>,
    );
    expect(el.querySelector('.ps-ui-top')).not.toBeNull();
    expect(el.querySelector('.ps-ui-strip__item')).not.toBeNull();
    expect(el.textContent).toContain('Полотно');
  });

  it('renames the project as one undoable command', async () => {
    const el = await mount(<TopBar />);
    const input = el.querySelector<HTMLInputElement>('.ps-ui-top__name')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(input, 'Мій пост');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.focus();
      input.blur();
    });
    expect(useEditor.getState().doc.name).toBe('Мій пост');
    expect(useEditor.getState().history.canUndo).toBe(true);
  });

  it('shows properties for each layer type and the layers tree', async () => {
    const s = useEditor.getState();
    const ab = s.activeArtboardId;
    const img = createImageLayer(ab, 'missing', { x: 0, y: 0, width: 400, height: 300 });
    const txt = createTextLayer(ab, { x: 10, y: 10, width: 300, height: 80 }, 'Привіт');
    const shp = createShapeLayer(ab, 'arrow', { x: 0, y: 0, width: 100, height: 20 });
    s.apply('seed', (d) => {
      addLayer(d, img);
      addLayer(d, txt);
      addLayer(d, shp);
    });
    const el = await mount(<Sidebar />);
    expect(el.querySelectorAll('[role="treeitem"]').length).toBe(3);
    for (const id of [img.id, txt.id, shp.id]) {
      await act(async () => useEditor.getState().select([id]));
      expect(el.querySelector('.ps-ui-props__title')).not.toBeNull();
    }
    await act(async () => useEditor.getState().select([img.id, txt.id, shp.id]));
    expect(el.textContent).toContain('3');
  });

  it('applies the post frame from the artboard panel as one command', async () => {
    await act(async () => useEditor.getState().select([]));
    const el = await mount(<Sidebar />);
    for (let i = 0; i < 20 && !el.querySelector('.ps-feat-frame__preset'); i++) {
      await act(async () => new Promise((r) => setTimeout(r, 10)));
    }
    const preset = el.querySelector<HTMLButtonElement>('.ps-feat-frame__preset--dark');
    expect(preset).not.toBeNull();
    const before = useEditor.getState().historyVersion;
    await act(async () => preset!.click());
    const s = useEditor.getState();
    expect(s.historyVersion).toBe(before + 1);
    const ab = s.doc.artboards.find((a) => a.id === s.activeArtboardId)!;
    expect(ab.background).toEqual({ type: 'solid', color: '#14161b' });
    expect(Object.values(s.doc.layers).some((l) => l.role === 'frame-handle')).toBe(true);
  });

  it('lists shortcuts in the cheat sheet', async () => {
    const el = await mount(<ShortcutSheet />);
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    void el;
    expect(document.body.textContent).toContain('Нове полотно');
  });
});
