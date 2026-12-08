/** Title fitter (text layer panel): shorter versions of the title that fit the box at the current font size. */
import { useEffect, useMemo, useState } from 'react';
import { Check, Cpu, Scissors, TriangleAlert } from 'lucide-react';
import { isProviderReady } from '@/ai/keys';
import { localShortenTitle, webGpuAvailable } from '@/ai/local/local';
import { buildTitleFitRequest } from '@/ai/prompts';
import { validateTitleOptions } from '@/ai/schemas';
import { estimateMaxChars, isOverflowing, selectFitOptions, textFits, type FitOption } from '@/ai/titlefit';
import { updateLayer } from '@/core/ops';
import { editor, singleSelected, useEditor } from '@/core/store';
import type { TextLayer } from '@/core/types';
import { useT } from '@/i18n';
import { Section } from '@/ui/properties/Section';
import { AiErrorBox, BusyRow, NoKeyHint } from './parts';
import { useAiSettings } from './useAiSettings';
import { useAiTask } from './useAiTask';
import './ai.css';

const OPTION_COUNT = 3;
/** Ask for a few more than shown, so non-fitting ones can be dropped. */
const ASK_COUNT = 5;

export default function TitleFitPanel() {
  const t = useT();
  const layer = useEditor((s) => {
    const l = singleSelected(s);
    return l?.type === 'text' ? l : null;
  });
  const settings = useAiSettings();
  const task = useAiTask();
  const [options, setOptions] = useState<{ layerId: string; list: FitOption[] } | null>(null);
  const [progress, setProgress] = useState('');

  const layerId = layer?.id;
  useEffect(() => {
    setOptions(null);
    task.clearError();
    // Reset when another layer is selected.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerId]);

  const overflowing = useMemo(() => (layer ? isOverflowing(layer) : false), [layer]);
  if (!layer || !layer.text.trim()) return null;

  const ready = isProviderReady(settings);
  const local = settings.localEnabled && webGpuAvailable();
  const busy = task.status !== 'idle';

  const finish = (l: TextLayer, candidates: string[]) => {
    const current = editor().doc.layers[l.id];
    if (!current || current.type !== 'text') return;
    setOptions({
      layerId: l.id,
      list: selectFitOptions(candidates, (txt) => textFits(current, txt), current.text, OPTION_COUNT),
    });
  };

  const suggest = async () => {
    const req = buildTitleFitRequest({
      title: layer.text,
      maxChars: estimateMaxChars(layer),
      count: ASK_COUNT,
    });
    const res = await task.run(req, (raw) => validateTitleOptions(raw, ASK_COUNT));
    if (res) finish(layer, res.options);
  };

  const suggestLocal = async () => {
    const res = await task.runLocal((signal) =>
      localShortenTitle(layer.text, estimateMaxChars(layer), signal, (f, text) =>
        setProgress(f < 1 ? `${Math.round(f * 100)}% ${text}` : ''),
      ),
    );
    setProgress('');
    if (res) finish(layer, res);
  };

  const apply = (text: string) => {
    editor().apply(t('ai.cmd.fitTitle'), (d) => updateLayer<TextLayer>(d, layer.id, { text }));
    setOptions(null);
  };

  const list = options?.layerId === layer.id ? options.list : null;

  return (
    <Section title={t('ai.fit.title')} id="ai-titlefit" defaultOpen={overflowing}>
      <div className="ps-ai-panel" data-testid="ai-titlefit">
        <p className={`ps-ai-status ${overflowing ? 'is-bad' : 'is-good'}`}>
          {overflowing ? (
            <TriangleAlert size={14} aria-hidden="true" />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          {overflowing ? t('ai.fit.overflow') : t('ai.fit.fits')}
        </p>
        <p className="ps-ai-muted">{t('ai.fit.hint')}</p>
        {!ready && !local && <NoKeyHint />}
        <div className="ps-ai-actions">
          {ready && (
            <button
              type="button"
              className="ps-btn ps-btn--primary"
              onClick={suggest}
              disabled={busy}
              data-testid="ai-fit-suggest"
            >
              <Scissors size={14} aria-hidden="true" />
              {t('ai.fit.suggest')}
            </button>
          )}
          {local && (
            <button type="button" className="ps-btn" onClick={suggestLocal} disabled={busy}>
              <Cpu size={14} aria-hidden="true" />
              {t('ai.fit.suggestLocal')}
              <span className="ps-ai-badge">{t('ai.local.experimental')}</span>
            </button>
          )}
        </div>
        {task.status === 'running' && (
          <BusyRow label={progress || t('ai.common.working')} onCancel={task.cancel} />
        )}
        {task.error && <AiErrorBox error={task.error} onClose={task.clearError} />}
        {list && (
          <ul className="ps-ai-options" data-testid="ai-fit-options">
            {list.length === 0 && <li className="ps-ai-muted">{t('ai.fit.none')}</li>}
            {list.map((o) => (
              <li key={o.text} className="ps-ai-option ps-ai-option--stack">
                <span className="ps-ai-option__text">{o.text}</span>
                <span className={`ps-ai-fitbadge ${o.fits ? 'is-good' : 'is-bad'}`}>
                  {o.fits ? t('ai.fit.optionFits') : t('ai.fit.optionTooLong')}
                </span>
                <button type="button" className="ps-btn" onClick={() => apply(o.text)}>
                  {t('ai.fit.apply')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  );
}
