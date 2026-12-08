/**
 * Pointer / wheel / keyboard plumbing of the canvas: viewport gestures (wheel, pinch, space / middle drag)
 * are handled here; everything else is dispatched to the active tool.
 */
import { useEffect, type RefObject } from 'react';
import { isMac } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import type { Point } from '@/core/types';
import { getTool, type EditorTool, type ToolPointerEvent } from '@/plugins/registry';
import { canvasUi, setCanvasUi } from './canvasStore';
import { screenToArtboard, toolContext } from './context';
import { commitTextEdit } from './textEdit';
import { clampZoom, panBy, zoomAt } from './viewport';

const TOUCH_HOLD_MS = 120;
const TOUCH_SLOP_PX = 4;
const DBL_MS = 350;
const DBL_PX = 8;

function isTextInput(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)
    return true;
  if (el instanceof HTMLInputElement)
    return !['checkbox', 'radio', 'range', 'button', 'color', 'file'].includes(el.type);
  return false;
}

function activeTool(): EditorTool | undefined {
  return getTool(useEditor.getState().activeToolId);
}

export interface CanvasInputApi {
  /** Re-apply the effective cursor (tool cursor, or grab while panning). */
  refreshCursor(): void;
  setToolCursor(c: string): void;
}

export function useCanvasInput(
  rootRef: RefObject<HTMLDivElement | null>,
  api: { current: CanvasInputApi | null },
) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    let rect = root.getBoundingClientRect();
    const updateRect = () => {
      rect = root.getBoundingClientRect();
    };
    const ro = new ResizeObserver(updateRect);
    ro.observe(root);
    window.addEventListener('scroll', updateRect, true);

    /* ----- cursor ----- */
    let toolCursor = activeTool()?.cursor ?? 'default';
    const refreshCursor = () => {
      const cu = canvasUi();
      root.style.cursor = cu.panning ? 'grabbing' : cu.spaceDown ? 'grab' : toolCursor;
    };
    api.current = {
      refreshCursor,
      setToolCursor(c) {
        toolCursor = c;
        refreshCursor();
      },
    };
    refreshCursor();

    /* ----- state ----- */
    const pointers = new Map<number, Point>();
    let activeId: number | null = null;
    let delivered = false;
    let moved = false;
    let pending: ToolPointerEvent | null = null;
    let pendingTimer = 0;
    let pan: { id: number; last: Point } | null = null;
    let pinch: { dist: number; mid: Point; zoom: number; panX: number; panY: number } | null = null;
    let swallow = false; // after a pinch: ignore pointers until all are up
    let lastUp: { t: number; p: Point } | null = null;

    const toEvent = (e: PointerEvent): ToolPointerEvent => {
      const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      return {
        point: screenToArtboard(screen),
        screen,
        button: e.button,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        modKey: isMac ? e.metaKey : e.ctrlKey,
        pressure: e.pressure,
        pointerType: e.pointerType,
        native: e,
      };
    };

    let downScreen: Point = { x: 0, y: 0 };
    const deliverDown = (te: ToolPointerEvent) => {
      delivered = true;
      moved = false;
      downScreen = te.screen;
      activeTool()?.onPointerDown?.(te, toolContext);
    };

    const flushPending = () => {
      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = 0;
      const p = pending;
      pending = null;
      if (p) deliverDown(p);
    };

    const endToolGesture = (te: ToolPointerEvent) => {
      if (delivered) activeTool()?.onPointerUp?.(te, toolContext);
      delivered = false;
      activeId = null;
      pending = null;
      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = 0;
    };

    const isUi = (t: EventTarget | null) => t instanceof Element && !!t.closest('[data-cv-ui]');

    const pinchMetrics = () => {
      const [a, b] = [...pointers.values()];
      return {
        dist: Math.hypot(b!.x - a!.x, b!.y - a!.y),
        mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 },
      };
    };

    /* ----- pointer ----- */
    const onDown = (e: PointerEvent) => {
      if (isUi(e.target)) return;
      updateRect();
      // Prevent the compat mousedown (focus changes, text selection); handle focus ourselves.
      e.preventDefault();
      const ae = document.activeElement;
      if (ae instanceof HTMLElement && ae !== root && ae !== document.body) ae.blur();
      root.focus({ preventScroll: true });

      const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      pointers.set(e.pointerId, screen);
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }

      if (e.pointerType === 'touch' && pointers.size >= 2) {
        // Second finger: cancel / finish the one-finger gesture and pinch-zoom instead.
        if (activeId !== null) {
          if (pending) {
            pending = null;
            if (pendingTimer) clearTimeout(pendingTimer);
            pendingTimer = 0;
            activeId = null;
          } else endToolGesture(toEvent(e));
        }
        const v = useEditor.getState().viewport;
        const m = pinchMetrics();
        pinch = { dist: m.dist || 1, mid: m.mid, zoom: v.zoom, panX: v.panX, panY: v.panY };
        swallow = true;
        return;
      }
      if (swallow) return;

      if (e.button === 1 || (e.button === 0 && canvasUi().spaceDown)) {
        pan = { id: e.pointerId, last: screen };
        setCanvasUi({ panning: true });
        refreshCursor();
        return;
      }
      if (activeId !== null) return; // ignore extra pens / mice while a gesture runs
      activeId = e.pointerId;
      const te = toEvent(e);
      if (e.pointerType === 'touch') {
        pending = te;
        pendingTimer = window.setTimeout(flushPending, TOUCH_HOLD_MS);
        return;
      }
      deliverDown(te);
    };

    const onMove = (e: PointerEvent) => {
      const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, screen);

      if (pinch) {
        if (pointers.size < 2) return;
        const m = pinchMetrics();
        const z = clampZoom((pinch.zoom * m.dist) / pinch.dist);
        const ax = (pinch.mid.x - pinch.panX) / pinch.zoom;
        const ay = (pinch.mid.y - pinch.panY) / pinch.zoom;
        useEditor.getState().setViewport({ zoom: z, panX: m.mid.x - ax * z, panY: m.mid.y - ay * z });
        return;
      }
      if (pan && e.pointerId === pan.id) {
        panBy(screen.x - pan.last.x, screen.y - pan.last.y);
        pan.last = screen;
        return;
      }
      if (swallow) return;
      if (activeId !== null && e.pointerId !== activeId) return;
      const te = toEvent(e);
      if (pending) {
        const p = pending.screen;
        if (Math.hypot(screen.x - p.x, screen.y - p.y) < TOUCH_SLOP_PX) return;
        flushPending();
      }
      if (activeId !== null && delivered && !moved) {
        if (Math.hypot(screen.x - downScreen.x, screen.y - downScreen.y) > 3) moved = true;
      }
      if (activeId === null && e.pointerType !== 'mouse') return; // no hover for touch / pen in the air
      activeTool()?.onPointerMove?.(te, toolContext);
    };

    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      try {
        if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (pinch) {
        if (pointers.size < 2) pinch = null;
        if (!pointers.size) swallow = false;
        return;
      }
      if (swallow) {
        if (!pointers.size) swallow = false;
        return;
      }
      if (pan && e.pointerId === pan.id) {
        pan = null;
        setCanvasUi({ panning: false });
        refreshCursor();
        return;
      }
      if (e.pointerId !== activeId) return;
      if (pending) flushPending();
      const te = toEvent(e);
      const wasMoved = moved;
      endToolGesture(te);
      if (e.type !== 'pointerup' || wasMoved) {
        lastUp = null;
        return;
      }
      const now = performance.now();
      if (
        lastUp &&
        now - lastUp.t < DBL_MS &&
        Math.hypot(te.screen.x - lastUp.p.x, te.screen.y - lastUp.p.y) < DBL_PX
      ) {
        lastUp = null;
        activeTool()?.onDoubleClick?.(te, toolContext);
      } else lastUp = { t: now, p: te.screen };
    };

    const onLeave = () => {
      if (activeId === null && canvasUi().hoverId) setCanvasUi({ hoverId: null });
    };

    /* ----- wheel / trackpad ----- */
    const onWheel = (e: WheelEvent) => {
      if (isUi(e.target)) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const s = useEditor.getState();
      if (e.ctrlKey || e.metaKey) {
        const d = Math.max(-40, Math.min(40, dy));
        const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        s.setViewport(zoomAt(s.viewport, s.viewport.zoom * Math.exp(-d * 0.01), at));
        return;
      }
      if (e.shiftKey && !dx) panBy(-dy, 0);
      else panBy(-dx, -dy);
    };

    // Safari trackpad pinch.
    let gestureStart: { zoom: number } | null = null;
    let lastMouse: Point = { x: rect.width / 2, y: rect.height / 2 };
    const onMouseMoveTrack = (e: MouseEvent) => {
      lastMouse = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStart = { zoom: useEditor.getState().viewport.zoom };
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (!gestureStart) return;
      const scale = (e as Event & { scale?: number }).scale ?? 1;
      const s = useEditor.getState();
      s.setViewport(zoomAt(s.viewport, gestureStart.zoom * scale, lastMouse));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gestureStart = null;
    };

    /* ----- keyboard ----- */
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isTextInput(e.target)) return;
      if (useEditor.getState().ui.dialog) return;
      const tgt = e.target;
      const onCanvas =
        tgt === document.body ||
        tgt === document.documentElement ||
        (tgt instanceof Node && root.contains(tgt));
      if (e.key === ' ' && onCanvas) {
        e.preventDefault();
        if (!canvasUi().spaceDown) {
          setCanvasUi({ spaceDown: true });
          refreshCursor();
        }
        return;
      }
      const tool = activeTool();
      if (tool?.onKeyDown?.(e, toolContext)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ' && canvasUi().spaceDown) {
        setCanvasUi({ spaceDown: false });
        refreshCursor();
      }
    };
    const onBlur = () => {
      if (canvasUi().spaceDown || canvasUi().panning) {
        setCanvasUi({ spaceDown: false, panning: false });
        pan = null;
        refreshCursor();
      }
    };

    /* ----- tool switching ----- */
    let currentTool = useEditor.getState().activeToolId;
    getTool(currentTool)?.onActivate?.(toolContext);
    const unsubTool = useEditor.subscribe((s) => {
      if (s.activeToolId === currentTool) return;
      const prev = getTool(currentTool);
      currentTool = s.activeToolId;
      if (activeId !== null && delivered) {
        // A gesture was running (e.g. shortcut pressed while dragging): end it.
        delivered = false;
        activeId = null;
      }
      prev?.onDeactivate?.(toolContext);
      commitTextEdit();
      setCanvasUi({ hoverId: null, marquee: null, guides: [], draft: null });
      const next = getTool(currentTool);
      toolCursor = next?.cursor ?? 'default';
      refreshCursor();
      next?.onActivate?.(toolContext);
    });

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('pointerleave', onLeave);
    root.addEventListener('wheel', onWheel, { passive: false });
    root.addEventListener('mousemove', onMouseMoveTrack, { passive: true });
    root.addEventListener('gesturestart', onGestureStart);
    root.addEventListener('gesturechange', onGestureChange);
    root.addEventListener('gestureend', onGestureEnd);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);

    return () => {
      unsubTool();
      getTool(currentTool)?.onDeactivate?.(toolContext);
      if (pendingTimer) clearTimeout(pendingTimer);
      ro.disconnect();
      window.removeEventListener('scroll', updateRect, true);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp);
      root.removeEventListener('pointercancel', onUp);
      root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('wheel', onWheel);
      root.removeEventListener('mousemove', onMouseMoveTrack);
      root.removeEventListener('gesturestart', onGestureStart);
      root.removeEventListener('gesturechange', onGestureChange);
      root.removeEventListener('gestureend', onGestureEnd);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      api.current = null;
    };
  }, [rootRef, api]);
}
