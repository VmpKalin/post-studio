/** AI settings: provider, keys (stored only in this browser, each with Delete), model, output language, local model. */
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Cpu, KeyRound, PlugZap, Trash2 } from 'lucide-react';
import { testConnection } from '@/ai/client';
import { toAiError } from '@/ai/errors';
import { ANTHROPIC_MODELS, deleteKey, getKey, maskKey, setKey, updateSettings } from '@/ai/keys';
import { AiError, type OutputLanguage, type ProviderId } from '@/ai/types';
import { editor } from '@/core/store';
import { formatBytes } from '@/smart/ml/models';
import { LOCAL_MODEL_BYTES, LOCAL_MODEL_NAME, webGpuAvailable } from '@/ai/local/local';
import { useT } from '@/i18n';
import { Modal } from '@/ui/import/Modal';
import { Segmented, Toggle } from '@/ui/controls';
import { AiErrorBox } from './parts';
import { useAiSettings } from './useAiSettings';
import './ai.css';

function KeyField({ provider, label }: { provider: ProviderId; label: string }) {
  const t = useT();
  useAiSettings(); // re-render on key changes
  const stored = getKey(provider);
  const [draft, setDraft] = useState('');
  return (
    <div className="ps-ai-field">
      <span className="ps-label">{label}</span>
      {stored ? (
        <div className="ps-ai-row">
          <span className="ps-ai-key" data-testid={`ai-key-${provider}`}>
            <KeyRound size={14} aria-hidden="true" />
            {maskKey(stored)}
          </span>
          <button
            type="button"
            className="ps-btn ps-btn--danger"
            onClick={() => deleteKey(provider)}
            data-testid={`ai-delete-key-${provider}`}
          >
            <Trash2 size={14} aria-hidden="true" />
            {t('ai.settings.deleteKey')}
          </button>
        </div>
      ) : (
        <form
          className="ps-ai-row"
          onSubmit={(e) => {
            e.preventDefault();
            setKey(provider, draft);
            setDraft('');
          }}
        >
          <input
            className="ps-input ps-ai-grow"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            placeholder={t('ai.settings.keyPlaceholder')}
            aria-label={label}
            onChange={(e) => setDraft(e.target.value)}
            data-testid={`ai-key-input-${provider}`}
          />
          <button type="submit" className="ps-btn" disabled={!draft.trim()}>
            {t('ai.settings.saveKey')}
          </button>
        </form>
      )}
    </div>
  );
}

export default function SettingsDialog() {
  const t = useT();
  const s = useAiSettings();
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<
    { ok: true; name: string } | { ok: false; error: AiError } | null
  >(null);
  const webgpu = webGpuAvailable();
  const ctrl = useRef<AbortController | null>(null);
  const known = (ANTHROPIC_MODELS as readonly string[]).includes(s.anthropicModel);
  const [custom, setCustom] = useState(!known);
  const [customDraft, setCustomDraft] = useState(known ? '' : s.anthropicModel);

  useEffect(() => {
    return () => ctrl.current?.abort();
  }, []);

  const close = () => editor().setUi({ dialog: null });

  const test = async () => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setTesting(true);
    setTestResult(null);
    try {
      const name = await testConnection(s, c.signal);
      setTestResult({ ok: true, name });
    } catch (e) {
      const err = toAiError(e);
      if (err.kind !== 'aborted') setTestResult({ ok: false, error: err });
    } finally {
      setTesting(false);
    }
  };

  const localSize = formatBytes(LOCAL_MODEL_BYTES);

  return (
    <Modal
      title={t('ai.settings.title')}
      onClose={close}
      footer={
        <button type="button" className="ps-btn ps-btn--primary" onClick={close}>
          {t('ai.settings.done')}
        </button>
      }
    >
      <div className="ps-ai-form" data-testid="ai-settings">
        <p className="ps-ai-muted">{t('ai.settings.intro')}</p>

        <div className="ps-ai-field">
          <span className="ps-label">{t('ai.settings.provider')}</span>
          <Segmented<ProviderId>
            label={t('ai.settings.provider')}
            value={s.provider}
            options={[
              { value: 'anthropic', label: t('ai.settings.anthropic') },
              { value: 'openai', label: t('ai.settings.openai') },
            ]}
            onChange={(v) => {
              updateSettings({ provider: v });
              setTestResult(null);
            }}
          />
        </div>

        {s.provider === 'anthropic' ? (
          <fieldset className="ps-ai-group">
            <legend>{t('ai.settings.anthropic')}</legend>
            <KeyField provider="anthropic" label={t('ai.settings.anthropicKey')} />
            <p className="ps-ai-muted">{t('ai.settings.anthropicKeyHint')}</p>
            <label className="ps-ai-field">
              <span className="ps-label">{t('ai.settings.model')}</span>
              <select
                className="ps-select"
                value={custom ? '__custom' : s.anthropicModel}
                onChange={(e) => {
                  if (e.target.value === '__custom') setCustom(true);
                  else {
                    setCustom(false);
                    updateSettings({ anthropicModel: e.target.value });
                  }
                }}
                data-testid="ai-model"
              >
                {ANTHROPIC_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {t(`ai.models.${m}`)}
                  </option>
                ))}
                <option value="__custom">{t('ai.settings.customModel')}</option>
              </select>
            </label>
            {custom && (
              <input
                className="ps-input"
                value={customDraft}
                spellCheck={false}
                aria-label={t('ai.settings.customModel')}
                placeholder="claude-..."
                onChange={(e) => setCustomDraft(e.target.value)}
                onBlur={() => customDraft.trim() && updateSettings({ anthropicModel: customDraft.trim() })}
              />
            )}
          </fieldset>
        ) : (
          <fieldset className="ps-ai-group">
            <legend>{t('ai.settings.openai')}</legend>
            <label className="ps-ai-field">
              <span className="ps-label">{t('ai.settings.baseUrl')}</span>
              <input
                className="ps-input"
                value={s.openaiBaseUrl}
                spellCheck={false}
                placeholder="https://api.example.com/v1"
                onChange={(e) => updateSettings({ openaiBaseUrl: e.target.value })}
                data-testid="ai-base-url"
              />
            </label>
            <KeyField provider="openai" label={t('ai.settings.openaiKey')} />
            <label className="ps-ai-field">
              <span className="ps-label">{t('ai.settings.modelName')}</span>
              <input
                className="ps-input"
                value={s.openaiModel}
                spellCheck={false}
                placeholder="model-name"
                onChange={(e) => updateSettings({ openaiModel: e.target.value })}
                data-testid="ai-openai-model"
              />
            </label>
            <p className="ps-ai-muted">{t('ai.settings.corsNote')}</p>
          </fieldset>
        )}

        <div className="ps-ai-row">
          <button type="button" className="ps-btn" onClick={test} disabled={testing} data-testid="ai-test">
            <PlugZap size={15} aria-hidden="true" />
            {testing ? t('ai.settings.testing') : t('ai.settings.test')}
          </button>
          {testing && (
            <button type="button" className="ps-btn ps-btn--ghost" onClick={() => ctrl.current?.abort()}>
              {t('ai.common.cancelRequest')}
            </button>
          )}
          {testResult?.ok && (
            <span className="ps-ai-ok" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              {t('ai.settings.testOk', { name: testResult.name })}
            </span>
          )}
        </div>
        <p className="ps-ai-muted">{t('ai.settings.testHint')}</p>
        {testResult && !testResult.ok && <AiErrorBox error={testResult.error} />}

        <div className="ps-ai-field">
          <span className="ps-label">{t('ai.settings.language')}</span>
          <Segmented<OutputLanguage>
            label={t('ai.settings.language')}
            value={s.language}
            options={[
              { value: 'uk', label: t('ai.languages.uk') },
              { value: 'en', label: t('ai.languages.en') },
            ]}
            onChange={(v) => updateSettings({ language: v })}
          />
        </div>

        <fieldset className="ps-ai-group">
          <legend>
            <Cpu size={14} aria-hidden="true" /> {t('ai.local.title')}{' '}
            <span className="ps-ai-badge">{t('ai.local.experimental')}</span>
          </legend>
          {!webgpu ? (
            <p className="ps-ai-muted" data-testid="ai-webgpu-missing">
              {t('ai.local.unavailable')}
            </p>
          ) : (
            <>
              <p className="ps-ai-muted">
                {t('ai.local.description', { size: localSize, name: LOCAL_MODEL_NAME })}
              </p>
              <Toggle
                label={t('ai.local.enable')}
                checked={s.localEnabled}
                onChange={(v) => updateSettings({ localEnabled: v })}
                disabled={!webgpu}
              />
            </>
          )}
        </fieldset>

        <p className="ps-ai-muted">{t('ai.settings.privacy')}</p>
      </div>
    </Modal>
  );
}
