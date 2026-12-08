/**
 * The editor canvas: a DPR-sized <canvas> drawing the active artboard at viewport zoom / pan, an SVG overlay
 * (selection, handles, guides, safe zones, tool overlays), the in-place text editor and the zoom widget.
 */
import { useEffect, useRef } from 'react';
import { previewDocument } from '@/animation/previewHook';
import { onAssetsChanged } from '@/core/assets';
import { getArtboard } from '@/core/doc';
import { useEditor } from '@/core/store';
import type { Id, Layer, PostDocument } from '@/core/types';
import { useT } from '@/i18n';
import { renderArtboard } from '@/render';
import { setPortalHost } from './CanvasPortal';
import { canvasUi, hiddenIds, setCanvasUi, useCanvasUi } from './canvasStore';
import { setCanvasHost } from './context';
import { Overlay } from './Overlay';
import { Rulers } from './Rulers';
import { TextEditor } from './TextEditor';
import { commitTextEdit } from './textEdit';
import { useCanvasInput, type CanvasInputApi } from './useCanvasInput';
import { fitToScreen } from './viewport';
import { ZoomControl } from './ZoomControl';
import './canvas.css';

/** Document with the in-progress draft layer appended on top of its artboard. */
function withDraft(doc: PostDocument, draft: Layer | null, artboardId: Id): PostDocument {
  if (!draft) return doc;
  return {
    ...doc,
    layers: { ...doc.layers, [draft.id]: draft },
    artboards: doc.artboards.map((a) =>
      a.id === artboardId ? { ...a, children: [...a.children, draft.id] } : a,
    ),
  };
}

function cssVar(el: Element, name: string, fallback: string): string {
  return getComputedStyle(el).getPropertyValue(name).trim() || fallback;
}

export function CanvasView() {
  const t = useT();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputApi = useRef<CanvasInputApi | null>(null);
  const showRulers = useEditor((s) => s.ui.showRulers);
  const toolId = useEditor((s) => s.activeToolId);
  // Animation preview (Phase 5): while ui.previewTime is set, selection handles and tool overlays are hidden.
  const previewing = useEditor((s) => s.ui.previewTime !== null);

  useCanvasInput(rootRef, inputApi);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    const ctx = canvas.getContext('2d');
    let raf = 0;
    let checker: CanvasPattern | null = null;
    let checkerTheme = '';

    const getChecker = (c: CanvasRenderingContext2D): CanvasPattern | string => {
      const theme = useEditor.getState().ui.theme;
      if (checker && checkerTheme === theme) return checker;
      const a = cssVar(root, '--checker', '#e3e6eb');
      const b = cssVar(root, '--panel', '#ffffff');
      const tile = document.createElement('canvas');
      tile.width = 16;
      tile.height = 16;
      const tc = tile.getContext('2d');
      if (!tc) return b;
      tc.fillStyle = b;
      tc.fillRect(0, 0, 16, 16);
      tc.fillStyle = a;
      tc.fillRect(0, 0, 8, 8);
      tc.fillRect(8, 8, 8, 8);
      checker = c.createPattern(tile, 'repeat');
      checkerTheme = theme;
      return checker ?? b;
    };

    const draw = () => {
      raf = 0;
      if (!ctx) return;
      const st = useEditor.getState();
      const cu = canvasUi();
      const { width, height } = cu.size;
      const dpr = window.devicePixelRatio || 1;
      const pw = Math.max(1, Math.round(width * dpr));
      const ph = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pw) canvas.width = pw;
      if (canvas.height !== ph) canvas.height = ph;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pw, ph);
      const ab = getArtboard(st.doc, st.activeArtboardId);
      if (!ab || !width || !height) return;
      const { zoom, panX, panY } = st.viewport;
      const w = ab.width * zoom;
      const h = ab.height * zoom;

      // Drop shadow + checkerboard (visible where the background is transparent).
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.shadowColor = st.ui.theme === 'dark' ? 'rgba(0,0,0,0.55)' : 'rgba(16,24,40,0.16)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = getChecker(ctx);
      ctx.fillRect(panX, panY, w, h);
      ctx.restore();

      // Artboard content, clipped to the artboard.
      ctx.save();
      ctx.beginPath();
      ctx.rect(panX, panY, w, h);
      ctx.clip();
      ctx.setTransform(1, 0, 0, 1, panX * dpr, panY * dpr);
      const draftDoc = withDraft(st.doc, cu.draft, ab.id);
      // Animation preview (Phase 5): draw the artboard at ui.previewTime (src/animation/previewHook.ts).
      const doc = st.ui.previewTime === null ? draftDoc : previewDocument(draftDoc, ab.id, st.ui.previewTime);
      try {
        renderArtboard(ctx, doc, ab.id, {
          scale: zoom * dpr,
          quality: 'proxy',
          hidden: hiddenIds(),
          onAsyncReady: requestRender,
        });
      } catch (err) {
        if (import.meta.env.DEV) console.error('[canvas] render failed', err);
      }
      ctx.restore();
    };

    function requestRender() {
      if (!raf) raf = requestAnimationFrame(draw);
    }

    setCanvasHost({
      setCursor: (c) => inputApi.current?.setToolCursor(c),
      requestRender,
    });
    setPortalHost(root.querySelector<HTMLElement>('.ps-cv__ui'));

    /* ----- size + fit ----- */
    let fitKey = '';
    const fitKeyOf = () => {
      const s = useEditor.getState();
      const ab = getArtboard(s.doc, s.activeArtboardId);
      return ab ? `${ab.id}:${ab.width}x${ab.height}` : '';
    };
    const maybeFit = () => {
      const k = fitKeyOf();
      const { width, height } = canvasUi().size;
      if (k && k !== fitKey && width && height) {
        fitKey = k;
        fitToScreen();
      }
    };
    const ro = new ResizeObserver(() => {
      const prev = canvasUi().size;
      const width = root.clientWidth;
      const height = root.clientHeight;
      if (prev.width === width && prev.height === height) return;
      setCanvasUi({ size: { width, height } });
      if (prev.width && prev.height && fitKey) {
        // Keep the view centered while the panel layout changes.
        const s = useEditor.getState();
        s.setViewport({
          panX: s.viewport.panX + (width - prev.width) / 2,
          panY: s.viewport.panY + (height - prev.height) / 2,
        });
      }
      maybeFit();
      requestRender();
    });
    ro.observe(root);

    const unsubEditor = useEditor.subscribe((s, p) => {
      if (s.activeArtboardId !== p.activeArtboardId) {
        // Leave per-artboard editing states.
        commitTextEdit();
        setCanvasUi({ enteredGroupId: null, hoverId: null, marquee: null, guides: [] });
        if (s.activeToolId === 'crop') s.setTool('select');
      }
      if (s.doc !== p.doc || s.activeArtboardId !== p.activeArtboardId) maybeFit();
      if (
        s.doc !== p.doc ||
        s.activeArtboardId !== p.activeArtboardId ||
        s.renderTick !== p.renderTick ||
        s.viewport !== p.viewport ||
        s.ui.theme !== p.ui.theme ||
        s.ui.previewTime !== p.ui.previewTime
      )
        requestRender();
    });
    const unsubCanvas = useCanvasUi.subscribe((s, p) => {
      if (s.draft !== p.draft || s.hidden !== p.hidden || s.textEdit?.layer.id !== p.textEdit?.layer.id)
        requestRender();
    });
    const unsubAssets = onAssetsChanged(() => useEditor.getState().bumpRender());
    const onDpr = () => requestRender();
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener?.('change', onDpr);

    requestRender();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      unsubEditor();
      unsubCanvas();
      unsubAssets();
      mq.removeEventListener?.('change', onDpr);
      setCanvasHost(null);
      setPortalHost(null);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className={showRulers ? 'ps-cv ps-cv--rulers' : 'ps-cv'}
      tabIndex={-1}
      data-tool={toolId}
      aria-label={t('editor.canvas.label')}
      role="application"
    >
      <canvas ref={canvasRef} className="ps-cv__canvas" />
      {!previewing && <Overlay />}
      <TextEditor />
      {showRulers && <Rulers />}
      <ZoomControl />
      <div className="ps-cv__ui" />
    </div>
  );
}
