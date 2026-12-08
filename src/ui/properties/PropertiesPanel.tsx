import { Link, Lock } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { selectedLayers, useEditor } from '@/core/store';
import type { Layer } from '@/core/types';
import { useT } from '@/i18n';
import { ArtboardPanel } from './ArtboardPanel';
import { CommonProps } from './CommonProps';
import { ImageProps } from './ImageProps';
import { TextProps } from './TextProps';
import { EffectProps, GroupProps, MaskProps, ShapeProps, StickerProps } from './OtherProps';
import { setProps } from './edit';
import './properties.css';

function TypeProps({ layer }: { layer: Layer }) {
  switch (layer.type) {
    case 'image':
      return <ImageProps layer={layer} />;
    case 'text':
      return <TextProps layer={layer} />;
    case 'shape':
      return <ShapeProps layer={layer} />;
    case 'sticker':
      return <StickerProps layer={layer} />;
    case 'effect':
      return <EffectProps layer={layer} />;
    case 'mask':
      return <MaskProps layer={layer} />;
    case 'group':
      return <GroupProps layer={layer} />;
  }
}

/** Properties for the selection, or the artboard panel when nothing is selected. */
export function PropertiesPanel() {
  const t = useT();
  const layers = useEditor(useShallow((s) => selectedLayers(s)));
  if (!layers.length) return <ArtboardPanel />;
  const single = layers.length === 1 ? layers[0]! : null;
  return (
    <>
      <div className="ps-ui-props__title">
        <span className="ps-ui-props__name">
          {single ? single.name : t('ui.props.multi', { count: layers.length })}
        </span>
        {single?.linkId && (
          <span className="ps-ui-props__badge" title={t('ui.props.linkedHint')}>
            <Link size={12} aria-hidden="true" />
            {t('ui.props.linked')}
          </span>
        )}
        {single?.locked && (
          <button
            type="button"
            className="ps-ui-props__badge ps-ui-props__badge--btn"
            title={t('ui.layers.unlock')}
            onClick={() => setProps([single.id], { locked: false }, 'locked')}
          >
            <Lock size={12} aria-hidden="true" />
            {t('ui.props.locked')}
          </button>
        )}
      </div>
      <CommonProps layers={layers} />
      {single && <TypeProps layer={single} />}
    </>
  );
}
