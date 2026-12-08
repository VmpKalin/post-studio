/**
 * SVG overlay in artboard coordinates: safe zones, hover, selection boxes and handles, marquee,
 * snap guides and the active tool's own overlay. Strokes and handles keep a constant screen size.
 */
import { memo } from 'react';
import { getArtboard, layerBounds } from '@/core/doc';
import { getFormat } from '@/core/formats';
import { useEditor } from '@/core/store';
import type { Artboard, Id, Layer, PostDocument, Transform } from '@/core/types';
import { useT } from '@/i18n';
import { getTool } from '@/plugins/registry';
import { useCanvasUi } from './canvasStore';
import { toolContext } from './context';
import {
  CORNER_HANDLES,
  SIDE_HANDLES,
  corners,
  handlePosition,
  shapePointsToArtboard,
  showSideHandles,
} from './geometry';
import { isEffectivelyLocked } from './hitTest';
import { isTwoPointLine, selectionFrame } from './selection';

const HANDLE_PX = 8;
const POLY_KINDS = new Set(['line', 'arrow', 'path', 'highlighter']);

function pointsAttr(pts: { x: number; y: number }[]): string {
  let s = '';
  for (const p of pts) s += `${p.x},${p.y} `;
  return s;
}

/** Outline of one layer: rotated box, or the polyline for line-like shapes. */
function LayerOutline({ doc, id, className }: { doc: PostDocument; id: Id; className: string }) {
  const l = doc.layers[id];
  if (!l) return null;
  if (l.type === 'group') {
    const b = layerBounds(doc, id);
    if (!b) return null;
    return (
      <rect
        className={className}
        x={b.x}
        y={b.y}
        width={b.width}
        height={b.height}
        vectorEffect="non-scaling-stroke"
      />
    );
  }
  if (l.type === 'shape' && POLY_KINDS.has(l.kind) && l.points.length >= 2) {
    return (
      <polyline
        className={className}
        points={pointsAttr(shapePointsToArtboard(l.transform, l.points))}
        vectorEffect="non-scaling-stroke"
      />
    );
  }
  return (
    <polygon
      className={className}
      points={pointsAttr(corners(l.transform))}
      vectorEffect="non-scaling-stroke"
    />
  );
}

function Handles({ box, zoom, rotate }: { box: Transform; zoom: number; rotate: boolean }) {
  const s = HANDLE_PX / zoom;
  const list = showSideHandles(box, zoom) ? [...CORNER_HANDLES, ...SIDE_HANDLES] : CORNER_HANDLES;
  const top = handlePosition(box, 'n', zoom);
  const rot = handlePosition(box, 'rotate', zoom);
  return (
    <g>
      {rotate && (
        <>
          <line
            className="ps-cv-ov__stem"
            x1={top.x}
            y1={top.y}
            x2={rot.x}
            y2={rot.y}
            vectorEffect="non-scaling-stroke"
          />
          <circle
            className="ps-cv-ov__handle ps-cv-ov__handle--rotate"
            cx={rot.x}
            cy={rot.y}
            r={s * 0.6}
            vectorEffect="non-scaling-stroke"
          />
        </>
      )}
      {list.map((h) => {
        const p = handlePosition(box, h, zoom);
        return (
          <rect
            key={h}
            className="ps-cv-ov__handle"
            x={-s / 2}
            y={-s / 2}
            width={s}
            height={s}
            transform={`translate(${p.x} ${p.y}) rotate(${box.rotation})`}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
    </g>
  );
}

function SafeZones({ ab, zoom }: { ab: Artboard; zoom: number }) {
  const t = useT();
  const f = getFormat(ab.formatId);
  if (!f?.unsafe?.length) return null;
  const sx = ab.width / f.width;
  const sy = ab.height / f.height;
  const fs = 11 / zoom;
  return (
    <g className="ps-cv-ov__safe">
      <defs>
        <pattern
          id="ps-cv-hatch"
          patternUnits="userSpaceOnUse"
          width={10 / zoom}
          height={10 / zoom}
          patternTransform="rotate(45)"
        >
          <line x1={0} y1={0} x2={0} y2={10 / zoom} className="ps-cv-ov__hatch" strokeWidth={3 / zoom} />
        </pattern>
      </defs>
      {f.unsafe.map((z) => {
        const r = {
          x: z.rect.x * sx,
          y: z.rect.y * sy,
          width: z.rect.width * sx,
          height: z.rect.height * sy,
        };
        return (
          <g key={z.labelKey}>
            <rect
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              fill="url(#ps-cv-hatch)"
              className="ps-cv-ov__safe-zone"
              vectorEffect="non-scaling-stroke"
            />
            <text x={r.x + 6 / zoom} y={r.y + fs + 5 / zoom} fontSize={fs} className="ps-cv-ov__safe-label">
              {t(z.labelKey)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function ToolOverlay({ zoom }: { zoom: number }) {
  const toolId = useEditor((s) => s.activeToolId);
  const O = getTool(toolId)?.Overlay;
  return O ? <O ctx={toolContext} zoom={zoom} /> : null;
}

function SelectionLayer({ zoom }: { zoom: number }) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const toolId = useEditor((s) => s.activeToolId);
  const gesture = useCanvasUi((s) => s.gesture);
  const gestureFrame = useCanvasUi((s) => s.gestureFrame);
  const editingId = useCanvasUi((s) => s.textEdit?.layer.id ?? null);
  const hidden = useCanvasUi((s) => s.hidden);
  const ids = selection.filter((id) => id !== editingId && !hidden.includes(id) && doc.layers[id]);
  if (!ids.length) return null;
  const frame = selectionFrame(doc, ids);
  const locked = ids.some((id) => isEffectivelyLocked(doc, id));
  const multi = ids.length > 1 || doc.layers[ids[0]!]?.type === 'group';
  const showHandles =
    toolId === 'select' && !locked && gesture !== 'move' && gesture !== 'marquee' && !!frame;
  const single = frame?.single ?? null;
  const twoPoint = isTwoPointLine(single);
  const box = gestureFrame ?? frame?.box;
  return (
    <g>
      {ids.map((id) => (
        <LayerOutline
          key={id}
          doc={doc}
          id={id}
          className={multi ? 'ps-cv-ov__sel ps-cv-ov__sel--thin' : 'ps-cv-ov__sel'}
        />
      ))}
      {multi && box && (
        <polygon
          className="ps-cv-ov__frame"
          points={pointsAttr(corners(box))}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {showHandles && box && !twoPoint && <Handles box={box} zoom={zoom} rotate />}
      {showHandles && twoPoint && single && <Endpoints layer={single} zoom={zoom} />}
      {locked && frame && (
        <polygon
          className="ps-cv-ov__locked"
          points={pointsAttr(corners(frame.box))}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </g>
  );
}

function Endpoints({ layer, zoom }: { layer: Layer; zoom: number }) {
  if (layer.type !== 'shape') return null;
  const pts = shapePointsToArtboard(layer.transform, layer.points);
  const r = (HANDLE_PX * 0.65) / zoom;
  return (
    <g>
      {pts.map((p, i) => (
        <circle
          key={i}
          className="ps-cv-ov__handle"
          cx={p.x}
          cy={p.y}
          r={r}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  );
}

function HoverLayer() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const hoverId = useCanvasUi((s) => s.hoverId);
  const gesture = useCanvasUi((s) => s.gesture);
  const entered = useCanvasUi((s) => s.enteredGroupId);
  return (
    <g>
      {entered && doc.layers[entered] && <LayerOutline doc={doc} id={entered} className="ps-cv-ov__group" />}
      {hoverId && !gesture && !selection.includes(hoverId) && doc.layers[hoverId] && (
        <LayerOutline doc={doc} id={hoverId} className="ps-cv-ov__hover" />
      )}
    </g>
  );
}

function GuidesLayer() {
  const guides = useCanvasUi((s) => s.guides);
  const marquee = useCanvasUi((s) => s.marquee);
  return (
    <g>
      {guides.map((g, i) =>
        g.axis === 'x' ? (
          <line
            key={i}
            className="ps-cv-ov__guide"
            x1={g.pos}
            x2={g.pos}
            y1={g.from}
            y2={g.to}
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <line
            key={i}
            className="ps-cv-ov__guide"
            y1={g.pos}
            y2={g.pos}
            x1={g.from}
            x2={g.to}
            vectorEffect="non-scaling-stroke"
          />
        ),
      )}
      {marquee && (
        <rect
          className="ps-cv-ov__marquee"
          x={marquee.x}
          y={marquee.y}
          width={marquee.width}
          height={marquee.height}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </g>
  );
}

export const Overlay = memo(function Overlay() {
  const vp = useEditor((s) => s.viewport);
  const size = useCanvasUi((s) => s.size);
  const abId = useEditor((s) => s.activeArtboardId);
  const ab = useEditor((s) => getArtboard(s.doc, abId));
  const showSafe = useEditor((s) => s.ui.showSafeZones);
  if (!ab || !size.width) return null;
  return (
    <svg className="ps-cv__overlay" width={size.width} height={size.height} aria-hidden="true">
      <g transform={`translate(${vp.panX} ${vp.panY}) scale(${vp.zoom})`}>
        {showSafe && <SafeZones ab={ab} zoom={vp.zoom} />}
        <HoverLayer />
        <SelectionLayer zoom={vp.zoom} />
        <GuidesLayer />
        <ToolOverlay zoom={vp.zoom} />
      </g>
    </svg>
  );
});
