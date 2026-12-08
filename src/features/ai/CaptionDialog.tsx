/** Caption assistant: titles, post text and hashtags for a platform, from the visuals and a short note. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Cpu, Save, Sparkles, Type } from 'lucide-react';
import { buildCopyPost, copyText } from '@/ai/copy';
import { isProviderReady, getSettings } from '@/ai/keys';
import { localTitlesAndHashtags, webGpuAvailable } from '@/ai/local/local';
import { buildCaptionRequest, PLATFORMS } from '@/ai/prompts';
import { validateCaption } from '@/ai/schemas';
import type { AiImage, OutputLanguage, Platform } from '@/ai/types';
import { editor, useEditor } from '@/core/store';
import { useT } from '@/i18n';
import { Modal } from '@/ui/import/Modal';
import { Segmented, Toggle } from '@/ui/controls';
import { applyTitle, saveCaption } from './actions';
import { useCaption, syncCaptionWithDoc, parseHashtagInput, type CaptionSource } from './captionStore';
import { artboardImages, photoImages, selectedImageLayers } from './collect';
import { AiErrorBox, BusyRow, NoKeyHint } from './parts';
import { useAiSettings } from './useAiSettings';
import { useAiTask } from './useAiTask';
import './ai.css';

const set = useCaption.setState;

export default function CaptionDialog() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const activeId = useEditor((s) => s.activeArtboardId);
  const st = useCaption();
  const settings = useAiSettings();
  const task = useAiTask();
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState<string>('');

  // The text layer selected when the dialog opened gets the title (otherwise a new title layer is created).
  const target = useRef<string | null>(null);
  if (target.current === null) {
    const sel = editor().selection;
    const l = sel.length === 1 ? editor().doc.layers[sel[0]!] : undefined;
    target.current = l?.type === 'text' ? l.id : '';
  }
  const photos = useMemo(() => selectedImageLayers(doc, selection), [doc, selection]);

  useEffect(() => {
    syncCaptionWithDoc(editor().doc);
    if (photos.length) set({ source: 'selection' });
    else if (useCaption.getState().source === 'selection') set({ source: 'active' });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const localState = settings.localEnabled ? { available: webGpuAvailable() } : null;

  const ready = isProviderReady(settings);
  const busy = task.status !== 'idle' || preparing;
  const close = () => editor().setUi({ dialog: null });

  const gatherImages = async (): Promise<AiImage[]> => {
    if (!st.sendImages) return [];
    const d = editor().doc;
    if (st.source === 'selection' && photos.length) return photoImages(photos);
    const ids = st.source === 'all' ? d.artboards.map((a) => a.id) : [activeId];
    return artboardImages(d, ids);
  };

  const generate = async () => {
    task.clearError();
    setPreparing(true);
    let images: AiImage[];
    try {
      images = await gatherImages();
    } catch (e) {
      console.warn('[ai] could not prepare images', e);
      images = [];
    } finally {
      setPreparing(false);
    }
    const req = buildCaptionRequest({ platform: st.platform, language: st.language, note: st.note, images });
    const res = await task.run(req, validateCaption);
    if (!res) return;
    set({ titles: res.titles, post: res.post, hashtags: res.hashtags.join(' ') });
  };

  const generateLocal = async () => {
    if (!st.note.trim()) {
      editor().toast(t('ai.caption.localNeedsNote'), 'info');
      return;
    }
    const res = await task.runLocal((signal) =>
      localTitlesAndHashtags(st.note, st.language, signal, (f, text) =>
        setProgress(f < 1 ? `${Math.round(f * 100)}% ${text}` : ''),
      ),
    );
    setProgress('');
    if (!res) return;
    set({ titles: res.titles, hashtags: res.hashtags.join(' ') });
  };

  const copyPost = async () => {
    const d = editor().doc;
    const text = buildCopyPost({
      post: st.post,
      hashtags: parseHashtagInput(st.hashtags),
      altTexts: d.artboards.map((a) => ({ name: a.name, text: a.altText ?? '' })),
      altHeading: t('ai.alt.heading'),
    });
    const ok = await copyText(text);
    editor().toast(t(ok ? 'ai.common.copied' : 'ai.common.copyFailed'), ok ? 'success' : 'error');
  };

  const copyOnly = async (text: string) => {
    const ok = await copyText(text);
    editor().toast(t(ok ? 'ai.common.copied' : 'ai.common.copyFailed'), ok ? 'success' : 'error');
  };

  const save = () => {
    saveCaption({
      platform: st.platform,
      language: st.language,
      text: st.post,
      hashtags: parseHashtagInput(st.hashtags),
    });
    editor().toast(t('ai.caption.saved'), 'success');
  };

  const sources: { value: CaptionSource; label: string }[] = [
    ...(photos.length
      ? [{ value: 'selection' as const, label: t('ai.caption.sourceSelection', { count: photos.length }) }]
      : []),
    { value: 'active', label: t('ai.caption.sourceActive') },
    ...(doc.artboards.length > 1
      ? [{ value: 'all' as const, label: t('ai.caption.sourceAll', { count: doc.artboards.length }) }]
      : []),
  ];
  const targetName = target.current ? doc.layers[target.current]?.name : null;

  return (
    <Modal
      title={t('ai.caption.title')}
      onClose={close}
      footer={
        <>
          <button
            type="button"
            className="ps-btn"
            onClick={copyPost}
            disabled={!st.post.trim()}
            data-testid="ai-copy-post"
          >
            <Copy size={15} aria-hidden="true" />
            {t('ai.caption.copyPost')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            onClick={save}
            disabled={!st.post.trim()}
            data-testid="ai-save-caption"
          >
            <Save size={15} aria-hidden="true" />
            {t('ai.caption.save')}
          </button>
        </>
      }
    >
      <div className="ps-ai-form" data-testid="ai-caption">
        <div className="ps-ai-field">
          <span className="ps-label">{t('ai.caption.source')}</span>
          <Segmented
            label={t('ai.caption.source')}
            value={st.source}
            options={sources}
            onChange={(v) => set({ source: v })}
            disabled={!st.sendImages}
          />
          <Toggle
            label={t('ai.caption.sendImages')}
            checked={st.sendImages}
            onChange={(v) => set({ sendImages: v })}
          />
        </div>

        <label className="ps-ai-field">
          <span className="ps-label">{t('ai.caption.note')}</span>
          <textarea
            className="ps-input"
            rows={3}
            value={st.note}
            placeholder={t('ai.caption.notePlaceholder')}
            onChange={(e) => set({ note: e.target.value })}
            data-autofocus
            data-testid="ai-note"
          />
        </label>

        <div className="ps-ai-field">
          <span className="ps-label">{t('ai.caption.platform')}</span>
          <Segmented<Platform>
            label={t('ai.caption.platform')}
            value={st.platform}
            options={PLATFORMS.map((p) => ({ value: p, label: t(`ai.platforms.${p}`) }))}
            onChange={(v) => set({ platform: v })}
          />
          <p className="ps-ai-muted">{t(`ai.tones.${st.platform}`)}</p>
        </div>

        <div className="ps-ai-field">
          <span className="ps-label">{t('ai.common.language')}</span>
          <Segmented<OutputLanguage>
            label={t('ai.common.language')}
            value={st.language}
            options={[
              { value: 'uk', label: t('ai.languages.uk') },
              { value: 'en', label: t('ai.languages.en') },
            ]}
            onChange={(v) => set({ language: v })}
          />
        </div>

        {!ready && <NoKeyHint />}

        <div className="ps-ai-actions">
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            onClick={generate}
            disabled={!ready || busy}
            data-testid="ai-generate"
          >
            <Sparkles size={15} aria-hidden="true" />
            {t('ai.caption.generate')}
          </button>
          {localState && (
            <button
              type="button"
              className="ps-btn"
              onClick={generateLocal}
              disabled={busy || !localState.available}
              title={localState.available ? undefined : t('ai.local.unavailable')}
            >
              <Cpu size={15} aria-hidden="true" />
              {t('ai.caption.generateLocal')}
              <span className="ps-ai-badge">{t('ai.local.experimental')}</span>
            </button>
          )}
        </div>
        {localState && !localState.available && <p className="ps-ai-muted">{t('ai.local.unavailable')}</p>}

        {preparing && <p className="ps-ai-muted">{t('ai.common.preparing')}</p>}
        {task.status === 'running' && (
          <BusyRow label={progress || t('ai.common.working')} onCancel={task.cancel} />
        )}
        {task.error && <AiErrorBox error={task.error} onClose={task.clearError} />}

        {st.titles.length > 0 && (
          <div className="ps-ai-field">
            <span className="ps-label">{t('ai.caption.titles')}</span>
            <ul className="ps-ai-options" data-testid="ai-titles">
              {st.titles.map((title, i) => (
                <li key={i} className="ps-ai-option">
                  <span className="ps-ai-option__text">{title}</span>
                  <button
                    type="button"
                    className="ps-btn"
                    onClick={() => {
                      applyTitle(title, target.current || null);
                      editor().toast(t('ai.caption.titleApplied'), 'success');
                    }}
                    title={
                      targetName ? t('ai.caption.replaceIn', { name: targetName }) : t('ai.caption.addTitle')
                    }
                  >
                    <Type size={14} aria-hidden="true" />
                    {targetName ? t('ai.caption.useTitle') : t('ai.caption.addTitle')}
                  </button>
                  <button
                    type="button"
                    className="ps-btn ps-btn--ghost ps-btn--icon"
                    aria-label={t('ai.common.copy')}
                    title={t('ai.common.copy')}
                    onClick={() => void copyOnly(title)}
                  >
                    <Copy size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <label className="ps-ai-field">
          <span className="ps-label">{t('ai.caption.postText')}</span>
          <textarea
            className="ps-input"
            rows={7}
            value={st.post}
            onChange={(e) => set({ post: e.target.value })}
            data-testid="ai-post-text"
          />
        </label>
        <div className="ps-ai-row">
          <button
            type="button"
            className="ps-btn"
            disabled={!st.post.trim()}
            onClick={() => void copyOnly(st.post)}
          >
            <Copy size={14} aria-hidden="true" />
            {t('ai.caption.copyText')}
          </button>
        </div>

        <label className="ps-ai-field">
          <span className="ps-label">{t('ai.caption.hashtags')}</span>
          <input
            className="ps-input"
            value={st.hashtags}
            onChange={(e) => set({ hashtags: e.target.value })}
            data-testid="ai-hashtags"
          />
        </label>
        <p className="ps-ai-muted">
          {t('ai.caption.privacy', {
            provider: getSettings().provider === 'anthropic' ? 'Anthropic' : t('ai.settings.openaiShort'),
          })}
        </p>
      </div>
    </Modal>
  );
}
