/**
 * Auto-redact panel: start view (options + "Find sensitive data"), progress, and the review list.
 * Default export = image layer feature panel; ToolOptions = the hidden tool's options (artboard mode).
 */
import { Check, LoaderCircle, RotateCcw, ScanSearch, ShieldCheck, X } from 'lucide-react';
import { formatKeys } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import type { EffectKind } from '@/core/types';
import { useT } from '@/i18n';
import { Segmented, Toggle } from '@/ui/controls';
import { Section } from '@/ui/properties/Section';
import { maskText, type Suggestion } from '@/smart/redact/suggestions';
import { applyAccepted, endSession, startAssistant } from './run';
import {
  countAccepted,
  isBusy,
  setAllStatus,
  setHover,
  setPrefs,
  setSuggestionStatus,
  toggleSuggestion,
  useAutoredact,
} from './state';
import './autoredact.css';

export const AUTOREDACT_KEYS = 'shift+k';

function StartView() {
  const t = useT();
  const prefs = useAutoredact((s) => s.prefs);
  return (
    <>
      <p className="ps-ar__intro">{t('autoredact.intro')}</p>
      <div className="ps-ar__toggles">
        <Toggle
          label={t('autoredact.optText')}
          checked={prefs.text}
          onChange={(v) => setPrefs({ text: v })}
        />
        <Toggle
          label={t('autoredact.optNames')}
          checked={prefs.names}
          disabled={!prefs.text}
          onChange={(v) => setPrefs({ names: v })}
        />
        <Toggle
          label={t('autoredact.optFaces')}
          checked={prefs.faces}
          onChange={(v) => setPrefs({ faces: v })}
        />
      </div>
      <button
        type="button"
        className="ps-btn ps-btn--primary ps-ar__start"
        disabled={!prefs.text && !prefs.faces}
        onClick={() => void startAssistant()}
        data-testid="autoredact-start"
      >
        <ScanSearch size={16} aria-hidden="true" />
        {t('autoredact.start')}
        <span className="ps-kbd">{formatKeys(AUTOREDACT_KEYS)}</span>
      </button>
      <p className="ps-ar__privacy">
        <ShieldCheck size={14} aria-hidden="true" />
        {t('autoredact.privacy')}
      </p>
    </>
  );
}

function TargetLine() {
  const t = useT();
  const target = useAutoredact((s) => s.target);
  const name = useEditor((s) => (target?.layerId ? (s.doc.layers[target.layerId]?.name ?? '') : ''));
  if (!target) return null;
  return (
    <p className="ps-ar__note">
      {target.layerId ? t('autoredact.targetLayer', { name }) : t('autoredact.targetArtboard')}
    </p>
  );
}

function StatusView() {
  const t = useT();
  const phase = useAutoredact((s) => s.phase);
  const progress = useAutoredact((s) => s.progress);
  const errorKey = useAutoredact((s) => s.errorKey);
  const noteKey = useAutoredact((s) => s.noteKey);
  const count = useAutoredact((s) => s.suggestions.length);
  const busy = isBusy(phase);
  const percent =
    progress !== null && (phase === 'loading' || phase === 'reading')
      ? ` ${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`
      : '';
  const text =
    phase === 'error'
      ? t(errorKey ?? 'autoredact.errors.generic')
      : phase === 'done'
        ? count
          ? t('autoredact.phase.done', { count })
          : t('autoredact.phase.doneNone')
        : t(`autoredact.phase.${phase}`) + percent;
  const showBar = phase === 'loading' || phase === 'reading' || phase === 'faces';
  const known = progress !== null && phase !== 'faces';
  return (
    <div
      className={`ps-ar__status${phase === 'error' ? ' is-error' : ''}${phase === 'done' ? ' is-done' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="autoredact-status"
    >
      <div className="ps-ar__status-row">
        {busy && <LoaderCircle size={14} className="ps-ar__spin" aria-hidden="true" />}
        {phase === 'done' && <Check size={14} aria-hidden="true" />}
        <span>{text}</span>
        {busy && (
          <button
            type="button"
            className="ps-btn ps-btn--ghost ps-btn--icon ps-ar__mini"
            onClick={endSession}
            title={`${t('autoredact.cancel')} (Esc)`}
            aria-label={t('autoredact.cancel')}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {showBar && (
        <div className={`ps-ar__bar${known ? '' : ' is-indeterminate'}`} aria-hidden="true">
          <span style={known ? { width: `${Math.round((progress ?? 0) * 100)}%` } : undefined} />
        </div>
      )}
      {phase === 'error' && (
        <div className="ps-ar__row">
          <button type="button" className="ps-btn" onClick={() => void startAssistant()}>
            <RotateCcw size={14} aria-hidden="true" />
            {t('autoredact.retry')}
          </button>
          <button type="button" className="ps-btn ps-btn--ghost" onClick={endSession}>
            {t('autoredact.close')}
          </button>
        </div>
      )}
      {noteKey && phase === 'done' && <p className="ps-ar__note">{t(noteKey)}</p>}
      <TargetLine />
    </div>
  );
}

function Item({ s, hover }: { s: Suggestion; hover: boolean }) {
  const t = useT();
  const text = s.kind === 'face' ? t('autoredact.faceItem') : maskText(s.kind, s.text);
  return (
    <li
      className={`ps-ar__item is-${s.status}${hover ? ' is-hover' : ''}`}
      onMouseEnter={() => setHover(s.id)}
      onMouseLeave={() => setHover(null)}
    >
      <button
        type="button"
        className="ps-ar__item-main"
        onClick={() => toggleSuggestion(s.id)}
        onFocus={() => setHover(s.id)}
        onBlur={() => setHover(null)}
      >
        <span className="ps-ar__kind">{t(`autoredact.kinds.${s.kind}`)}</span>
        <span className="ps-ar__text">{text}</span>
      </button>
      <button
        type="button"
        className="ps-btn ps-btn--icon ps-ar__mini is-accept"
        aria-pressed={s.status === 'accepted'}
        title={t('autoredact.accept')}
        aria-label={`${t('autoredact.accept')}: ${t(`autoredact.kinds.${s.kind}`)}`}
        onClick={() => setSuggestionStatus(s.id, 'accepted')}
      >
        <Check size={14} />
      </button>
      <button
        type="button"
        className="ps-btn ps-btn--icon ps-ar__mini is-reject"
        aria-pressed={s.status === 'rejected'}
        title={t('autoredact.reject')}
        aria-label={`${t('autoredact.reject')}: ${t(`autoredact.kinds.${s.kind}`)}`}
        onClick={() => setSuggestionStatus(s.id, 'rejected')}
      >
        <X size={14} />
      </button>
    </li>
  );
}

function ReviewView() {
  const t = useT();
  const suggestions = useAutoredact((s) => s.suggestions);
  const hoverId = useAutoredact((s) => s.hoverId);
  const prefs = useAutoredact((s) => s.prefs);
  const accepted = countAccepted(suggestions);
  if (!suggestions.length) {
    return (
      <>
        <p className="ps-ar__hint">{t('autoredact.noneHint')}</p>
        <button type="button" className="ps-btn" onClick={endSession}>
          {t('autoredact.close')}
        </button>
      </>
    );
  }
  const hasText = suggestions.some((s) => s.kind !== 'face');
  const hasFaces = suggestions.some((s) => s.kind === 'face');
  const styleOptions = (kinds: EffectKind[]) =>
    kinds.map((k) => ({ value: k, label: t(`autoredact.styles.${k}`) }));
  return (
    <>
      {hasText && (
        <div className="ps-ar__field">
          <span className="ps-label">{t('autoredact.textStyle')}</span>
          <Segmented
            label={t('autoredact.textStyle')}
            value={prefs.textStyle}
            options={styleOptions(['redact', 'blur', 'pixelate'])}
            onChange={(v) => setPrefs({ textStyle: v })}
          />
          {prefs.textStyle !== 'redact' && <p className="ps-ar__hint">{t('autoredact.styleHint')}</p>}
        </div>
      )}
      {hasFaces && (
        <div className="ps-ar__field">
          <span className="ps-label">{t('autoredact.faceStyle')}</span>
          <Segmented
            label={t('autoredact.faceStyle')}
            value={prefs.faceStyle}
            options={styleOptions(['blur', 'pixelate', 'redact'])}
            onChange={(v) => setPrefs({ faceStyle: v })}
          />
        </div>
      )}
      <ul className="ps-ar__list" aria-label={t('autoredact.listLabel')} data-testid="autoredact-list">
        {suggestions.map((s) => (
          <Item key={s.id} s={s} hover={s.id === hoverId} />
        ))}
      </ul>
      <div className="ps-ar__row">
        <button type="button" className="ps-btn" onClick={() => setAllStatus('accepted')}>
          {t('autoredact.acceptAll')}
        </button>
        <button type="button" className="ps-btn" onClick={() => setAllStatus('rejected')}>
          {t('autoredact.rejectAll')}
        </button>
      </div>
      <button
        type="button"
        className="ps-btn ps-btn--primary"
        disabled={!accepted}
        onClick={applyAccepted}
        data-testid="autoredact-apply"
      >
        {accepted ? t('autoredact.apply', { count: accepted }) : t('autoredact.applyNone')}
      </button>
      <button type="button" className="ps-btn ps-btn--ghost" onClick={endSession}>
        {t('autoredact.close')}
      </button>
      <p className="ps-ar__hint">{t('autoredact.reviewHint')}</p>
    </>
  );
}

function Body() {
  const phase = useAutoredact((s) => s.phase);
  if (phase === 'idle') return <StartView />;
  return (
    <>
      <StatusView />
      {phase === 'done' && <ReviewView />}
    </>
  );
}

/** Feature panel for a selected image layer. */
export default function AutoredactPanel() {
  const t = useT();
  return (
    <Section title={t('autoredact.title')} id="autoredact">
      <div className="ps-ar" data-testid="autoredact-panel">
        <Body />
      </div>
    </Section>
  );
}

/** Options of the hidden assistant tool (shown when nothing is selected: whole artboard mode). */
export function ToolOptions() {
  return (
    <div className="ps-ar" data-testid="autoredact-panel">
      <Body />
    </div>
  );
}
