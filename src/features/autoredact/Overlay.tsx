/**
 * Canvas overlay of the auto-redact tool (artboard coordinates): the scanned area while working,
 * then one labeled box per suggestion. Clicks are handled by the tool (run.ts), not by the SVG.
 */
import { getArtboard } from '@/core/doc';
import { useEditor } from '@/core/store';
import type { Transform } from '@/core/types';
import { useT } from '@/i18n';
import type { ToolContext } from '@/plugins/registry';
import type { Suggestion } from '@/smart/redact/suggestions';
import { isBusy, useAutoredact } from './state';
import './autoredact.css';

function rotateAttr(b: { x: number; y: number; width: number; height: number; rotation: number }) {
  return b.rotation ? `rotate(${b.rotation} ${b.x + b.width / 2} ${b.y + b.height / 2})` : undefined;
}

function ScanFrame({ frame, zoom }: { frame: Transform; zoom: number }) {
  const t = useT();
  const fs = 12 / zoom;
  return (
    <g transform={rotateAttr(frame)}>
      <rect
        className="ps-ar-ov__scan"
        x={frame.x}
        y={frame.y}
        width={frame.width}
        height={frame.height}
        vectorEffect="non-scaling-stroke"
      />
      <text className="ps-ar-ov__scan-label" x={frame.x} y={frame.y - 6 / zoom} fontSize={fs}>
        {t('autoredact.scanning')}
      </text>
    </g>
  );
}

function Box({ s, zoom, hover }: { s: Suggestion; zoom: number; hover: boolean }) {
  const t = useT();
  const b = s.box;
  const fs = 11 / zoom;
  const pad = 3 / zoom;
  const label = t(`autoredact.kinds.${s.kind}`);
  const lw = label.length * fs * 0.6 + pad * 2;
  const lh = fs + pad * 2;
  const above = b.y - lh >= 0;
  const ly = above ? b.y - lh : b.y + b.height;
  return (
    <g
      transform={rotateAttr(b)}
      className={`ps-ar-ov__box is-${s.status}${hover ? ' is-hover' : ''}`}
      data-kind={s.kind}
    >
      {s.kind === 'face' ? (
        <ellipse
          cx={b.x + b.width / 2}
          cy={b.y + b.height / 2}
          rx={b.width / 2}
          ry={b.height / 2}
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <rect x={b.x} y={b.y} width={b.width} height={b.height} vectorEffect="non-scaling-stroke" />
      )}
      <rect className="ps-ar-ov__tag" x={b.x} y={ly} width={lw} height={lh} rx={2 / zoom} />
      <text className="ps-ar-ov__tag-text" x={b.x + pad} y={ly + pad + fs * 0.85} fontSize={fs}>
        {label}
      </text>
    </g>
  );
}

export default function AutoredactOverlay({ zoom }: { ctx: ToolContext; zoom: number }) {
  const phase = useAutoredact((s) => s.phase);
  const target = useAutoredact((s) => s.target);
  const suggestions = useAutoredact((s) => s.suggestions);
  const hoverId = useAutoredact((s) => s.hoverId);
  const activeId = useEditor((s) => s.activeArtboardId);
  const layerFrame = useEditor((s) =>
    target?.layerId ? (s.doc.layers[target.layerId]?.transform ?? null) : null,
  );
  const abW = useEditor((s) => (target ? (getArtboard(s.doc, target.artboardId)?.width ?? 0) : 0));
  const abH = useEditor((s) => (target ? (getArtboard(s.doc, target.artboardId)?.height ?? 0) : 0));
  const frame: Transform | null =
    layerFrame ??
    (target && !target.layerId && abW
      ? { x: 0, y: 0, width: abW, height: abH, rotation: 0, flipX: false, flipY: false }
      : null);
  if (!target || target.artboardId !== activeId) return null;
  const hovered = suggestions.find((s) => s.id === hoverId);
  return (
    <g className="ps-ar-ov">
      {isBusy(phase) && frame && <ScanFrame frame={frame} zoom={zoom} />}
      {suggestions.map((s) => (s.id === hoverId ? null : <Box key={s.id} s={s} zoom={zoom} hover={false} />))}
      {hovered && <Box s={hovered} zoom={zoom} hover />}
    </g>
  );
}
