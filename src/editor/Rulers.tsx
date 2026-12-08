import { useEditor } from '@/core/store';
import { useCanvasUi } from './canvasStore';

export const RULER_PX = 20;
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Major tick step (artboard px) so labels are at least ~60 screen px apart. */
export function rulerStep(zoom: number): number {
  return STEPS.find((s) => s * zoom >= 60) ?? STEPS[STEPS.length - 1]!;
}

function Ruler({ axis }: { axis: 'x' | 'y' }) {
  const vp = useEditor((s) => s.viewport);
  const size = useCanvasUi((s) => s.size);
  const len = axis === 'x' ? size.width : size.height;
  const pan = axis === 'x' ? vp.panX : vp.panY;
  const step = rulerStep(vp.zoom);
  const minor = step / 5;
  const first = Math.floor(-pan / vp.zoom / minor) * minor;
  const last = (len - pan) / vp.zoom;
  const ticks: { pos: number; v: number; major: boolean }[] = [];
  for (let v = first, n = 0; v <= last && n < 2000; v += minor, n++) {
    const rv = Math.round(v * 1000) / 1000;
    ticks.push({ pos: pan + rv * vp.zoom, v: rv, major: Math.abs(rv / step - Math.round(rv / step)) < 1e-6 });
  }
  const horizontal = axis === 'x';
  return (
    <svg
      className={`ps-cv-ruler ps-cv-ruler--${axis}`}
      width={horizontal ? len : RULER_PX}
      height={horizontal ? RULER_PX : len}
      aria-hidden="true"
    >
      {ticks.map((tk) => {
        const l = tk.major ? RULER_PX : RULER_PX * 0.3;
        return horizontal ? (
          <g key={tk.v}>
            <line x1={tk.pos} x2={tk.pos} y1={RULER_PX - l} y2={RULER_PX} />
            {tk.major && (
              <text x={tk.pos + 3} y={10}>
                {Math.round(tk.v)}
              </text>
            )}
          </g>
        ) : (
          <g key={tk.v}>
            <line y1={tk.pos} y2={tk.pos} x1={RULER_PX - l} x2={RULER_PX} />
            {tk.major && (
              <text x={10} y={tk.pos + 3} transform={`rotate(-90 10 ${tk.pos + 3})`}>
                {Math.round(tk.v)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Top and left rulers in artboard px (toggle: store.ui.showRulers). */
export function Rulers() {
  return (
    <>
      <Ruler axis="x" />
      <Ruler axis="y" />
      <div className="ps-cv-ruler-corner" />
    </>
  );
}
