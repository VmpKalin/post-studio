import { Suspense, useEffect, useState } from 'react';
import { activeArtboard, useEditor } from '@/core/store';
import type { Fill } from '@/core/types';
import { getTool, listFeatures } from '@/plugins/registry';
import { useT } from '@/i18n';
import { FillEditor, NumberField } from '../controls';
import { formatLabel, renameArtboard, resizeActiveArtboard } from '../commands';
import { Section } from './Section';

function setBackground(abId: string, fill: Fill, label: string) {
  useEditor.getState().apply(
    label,
    (d) => {
      const ab = d.artboards.find((a) => a.id === abId);
      if (ab) ab.background = fill;
    },
    { mergeKey: `ab:${abId}:bg` },
  );
}

/** Shown when nothing is selected: artboard settings, artboard features (post frame) and tool options. */
export function ArtboardPanel() {
  const t = useT();
  const ab = useEditor((s) => activeArtboard(s));
  const assets = useEditor((s) => s.doc.assets);
  const toolId = useEditor((s) => s.activeToolId);
  const [name, setName] = useState(ab.name);
  useEffect(() => setName(ab.name), [ab.name]);
  const tool = getTool(toolId);
  const ToolOptions = tool?.OptionsPanel;
  const features = listFeatures().filter(
    (f) => f.placement === 'artboard' && f.Panel && (f.isAvailable?.({ get: useEditor.getState }) ?? true),
  );

  return (
    <>
      {ToolOptions && (
        <Section title={t('ui.props.toolOptions', { tool: t(tool?.labelKey ?? '') })}>
          <ToolOptions />
        </Section>
      )}
      <Section title={t('ui.artboard.title')}>
        <label className="ps-ui-field">
          <span className="ps-label">{t('ui.artboard.name')}</span>
          <input
            className="ps-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name !== ab.name && renameArtboard(ab.id, name)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        <div className="ps-row">
          <NumberField
            label="W"
            name={t('ui.props.width')}
            value={ab.width}
            min={16}
            max={8192}
            onChange={(w) => resizeActiveArtboard(w, ab.height)}
          />
          <NumberField
            label="H"
            name={t('ui.props.height')}
            value={ab.height}
            min={16}
            max={8192}
            onChange={(h) => resizeActiveArtboard(ab.width, h)}
          />
        </div>
        <p className="ps-ui-props__note">{formatLabel(ab.formatId)}</p>
      </Section>
      <Section title={t('ui.artboard.background')}>
        <FillEditor
          label={t('ui.artboard.background')}
          value={ab.background}
          allowImage
          allowNone
          assets={Object.values(assets).filter((a) => a.mime.startsWith('image/'))}
          onChange={(f) => setBackground(ab.id, f, t('ui.cmd.background'))}
        />
      </Section>
      {features.map((f) => {
        const Panel = f.Panel!;
        return (
          <Suspense key={f.id} fallback={null}>
            <Panel />
          </Suspense>
        );
      })}
    </>
  );
}
