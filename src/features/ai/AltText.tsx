/** Alt text: generate (vision, after the send preview), edit, copy. Stored in Artboard.altText. */
import { useEffect, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { copyText } from '@/ai/copy';
import { isProviderReady } from '@/ai/keys';
import { buildAltTextRequest } from '@/ai/prompts';
import { validateAltTexts } from '@/ai/schemas';
import type { OutputLanguage } from '@/ai/types';
import { editor, useEditor } from '@/core/store';
import type { Artboard } from '@/core/types';
import { t, useT } from '@/i18n';
import { Modal } from '@/ui/import/Modal';
import { Segmented } from '@/ui/controls';
import { Section } from '@/ui/properties/Section';
import { setAltTexts } from './actions';
import { artboardImages } from './collect';
import { AiErrorBox, BusyRow, NoKeyHint } from './parts';
import { useAiSettings } from './useAiSettings';
import { useAiTask } from './useAiTask';
import './ai.css';

async function copyWithToast(text: string, t: (k: string) => string) {
  const ok = await copyText(text);
  editor().toast(t(ok ? 'ai.common.copied' : 'ai.common.copyFailed'), ok ? 'success' : 'error');
}

/** One editable alt text; commits on blur so typing stays smooth and each edit is one undo step. */
function AltField({ ab, showName }: { ab: Artboard; showName: boolean }) {
  const t = useT();
  const [draft, setDraft] = useState(ab.altText ?? '');
  useEffect(() => setDraft(ab.altText ?? ''), [ab.altText]);
  const commit = () => {
    if (draft.trim() !== (ab.altText ?? '')) setAltTexts({ [ab.id]: draft });
  };
  return (
    <div className="ps-ai-field">
      <div className="ps-ai-row ps-ai-row--between">
        <span className="ps-label">{showName ? ab.name : t('ai.alt.label')}</span>
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          aria-label={t('ai.common.copy')}
          title={t('ai.common.copy')}
          disabled={!draft.trim()}
          onClick={() => void copyWithToast(draft.trim(), t)}
        >
          <Copy size={14} aria-hidden="true" />
        </button>
      </div>
      <textarea
        className="ps-input"
        rows={3}
        value={draft}
        placeholder={t('ai.alt.placeholder')}
        aria-label={t('ai.alt.labelFor', { name: ab.name })}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        data-testid={`ai-alt-${ab.id}`}
      />
    </div>
  );
}

function useAltGenerate(ids: string[]) {
  const settings = useAiSettings();
  const task = useAiTask();
  const [lang, setLang] = useState<OutputLanguage>(settings.language);
  const [preparing, setPreparing] = useState(false);
  const generate = async () => {
    task.clearError();
    setPreparing(true);
    let images;
    try {
      images = await artboardImages(editor().doc, ids);
    } catch (e) {
      console.warn('[ai] could not render artboards', e);
      editor().toast(t('ai.errors.unknown'), 'error');
      return;
    } finally {
      setPreparing(false);
    }
    if (!images.length) return;
    const res = await task.run(buildAltTextRequest({ language: lang, images }), (raw) =>
      validateAltTexts(raw, images.length),
    );
    if (!res) return;
    const map: Record<string, string> = {};
    ids.slice(0, images.length).forEach((id, i) => (map[id] = res.altTexts[i]!));
    setAltTexts(map);
  };
  return { task, lang, setLang, generate, preparing, ready: isProviderReady(settings) };
}

function GenerateControls({ g, label }: { g: ReturnType<typeof useAltGenerate>; label: string }) {
  const t = useT();
  const busy = g.task.status !== 'idle' || g.preparing;
  return (
    <>
      {!g.ready && <NoKeyHint />}
      <div className="ps-ai-row">
        <Segmented<OutputLanguage>
          label={t('ai.common.language')}
          value={g.lang}
          options={[
            { value: 'uk', label: t('ai.languages.ukShort') },
            { value: 'en', label: t('ai.languages.enShort') },
          ]}
          onChange={g.setLang}
        />
        <button
          type="button"
          className="ps-btn ps-btn--primary"
          disabled={!g.ready || busy}
          onClick={g.generate}
          data-testid="ai-alt-generate"
        >
          <Sparkles size={14} aria-hidden="true" />
          {label}
        </button>
      </div>
      {g.preparing && <p className="ps-ai-muted">{t('ai.common.preparing')}</p>}
      {g.task.status === 'running' && <BusyRow label={t('ai.common.working')} onCancel={g.task.cancel} />}
      {g.task.error && <AiErrorBox error={g.task.error} onClose={g.task.clearError} />}
    </>
  );
}

/** Artboard panel (nothing selected): alt text of the active artboard. */
export function AltTextPanel() {
  const t = useT();
  const ab = useEditor(
    (s) => s.doc.artboards.find((a) => a.id === s.activeArtboardId) ?? s.doc.artboards[0]!,
  );
  const g = useAltGenerate([ab.id]);
  return (
    <Section title={t('ai.alt.title')} id="ai-alttext" defaultOpen={false}>
      <div className="ps-ai-panel" data-testid="ai-alt-panel">
        <AltField key={ab.id} ab={ab} showName={false} />
        <GenerateControls g={g} label={t('ai.alt.generate')} />
        <button
          type="button"
          className="ps-btn ps-btn--ghost"
          onClick={() => editor().setUi({ dialog: 'ai-alt-text' })}
        >
          {t('ai.alt.allArtboards')}
        </button>
      </div>
    </Section>
  );
}

/** Dialog: alt text for every artboard, generate all at once, copy all. */
export function AltTextDialog() {
  const t = useT();
  const artboards = useEditor((s) => s.doc.artboards);
  const g = useAltGenerate(artboards.map((a) => a.id));
  const all = artboards
    .filter((a) => a.altText?.trim())
    .map((a, i, arr) => (arr.length === 1 ? a.altText!.trim() : `${i + 1}. ${a.name}: ${a.altText!.trim()}`))
    .join('\n');
  return (
    <Modal
      title={t('ai.alt.dialogTitle')}
      onClose={() => editor().setUi({ dialog: null })}
      footer={
        <button type="button" className="ps-btn" disabled={!all} onClick={() => void copyWithToast(all, t)}>
          <Copy size={15} aria-hidden="true" />
          {t('ai.alt.copyAll')}
        </button>
      }
    >
      <div className="ps-ai-form" data-testid="ai-alt-dialog">
        <p className="ps-ai-muted">{t('ai.alt.hint')}</p>
        <GenerateControls g={g} label={t('ai.alt.generateAll', { count: artboards.length })} />
        {artboards.map((ab) => (
          <AltField key={ab.id} ab={ab} showName />
        ))}
      </div>
    </Modal>
  );
}

export default AltTextPanel;
