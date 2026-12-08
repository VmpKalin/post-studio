import { useRef, useState } from 'react';
import { useT } from '@/i18n';
import { PropertiesPanel } from './properties/PropertiesPanel';
import { LayersPanel } from './layers/LayersPanel';
import './Sidebar.css';

type Tab = 'props' | 'layers';

const KEY = 'ps.layersHeight';

function readHeight(): number {
  try {
    const v = parseInt(localStorage.getItem(KEY) ?? '', 10);
    return Number.isFinite(v) ? v : 280;
  } catch {
    return 280;
  }
}

/**
 * Right sidebar: properties on top, layers below with a draggable split.
 * On short or narrow screens the two areas become tabs (CSS decides, see Sidebar.css).
 */
export function Sidebar() {
  const t = useT();
  const [tab, setTab] = useState<Tab>('props');
  const [layersH, setLayersH] = useState(readHeight);
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);

  const clampH = (h: number) => {
    const total = root.current?.clientHeight ?? 800;
    return Math.round(Math.max(120, Math.min(total - 160, h)));
  };
  const save = (h: number) => {
    try {
      localStorage.setItem(KEY, String(h));
    } catch {
      /* ignore */
    }
  };

  return (
    <div ref={root} className="ps-ui-side" data-tab={tab}>
      <div className="ps-ui-side__tabs" role="tablist" aria-label={t('ui.side.label')}>
        {(['props', 'layers'] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`ps-ui-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`ps-ui-panel-${id}`}
            className="ps-ui-side__tab"
            onClick={() => setTab(id)}
          >
            {id === 'props' ? t('ui.side.properties') : t('ui.layers.title')}
          </button>
        ))}
      </div>
      <div
        className="ps-ui-side__props"
        id="ps-ui-panel-props"
        aria-label={t('ui.side.properties')}
        role="region"
      >
        <PropertiesPanel />
      </div>
      <div
        className="ps-ui-side__split"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t('ui.side.resize')}
        aria-valuenow={layersH}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, h: layersH };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          setLayersH(clampH(drag.current.h - (e.clientY - drag.current.y)));
        }}
        onPointerUp={() => {
          drag.current = null;
          save(layersH);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const h = clampH(layersH + (e.key === 'ArrowUp' ? 24 : -24));
          setLayersH(h);
          save(h);
        }}
      />
      <div
        className="ps-ui-side__layers"
        id="ps-ui-panel-layers"
        role="region"
        aria-label={t('ui.layers.title')}
        style={{ ['--ps-ui-layers-h' as string]: `${layersH}px` }}
      >
        <LayersPanel />
      </div>
    </div>
  );
}
