/** React hook: preview -> confirm -> run with cancel, with plain error state. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { destinationLabel, runStructured } from '@/ai/client';
import { toAiError } from '@/ai/errors';
import { AiError, type AiRequest } from '@/ai/types';
import { confirmSend } from './sendPreview';

export type TaskStatus = 'idle' | 'confirm' | 'running';

export interface AiTask {
  status: TaskStatus;
  error: AiError | null;
  /** Show the preview, then send. Resolves null when cancelled or failed (error is set on failure). */
  run<T>(req: AiRequest, validate: (raw: unknown) => T): Promise<T | null>;
  /** Run any async job with the same cancel / error handling (local model). */
  runLocal<T>(job: (signal: AbortSignal) => Promise<T>): Promise<T | null>;
  cancel(): void;
  clearError(): void;
}

export function useAiTask(): AiTask {
  const [status, setStatus] = useState<TaskStatus>('idle');
  const [error, setError] = useState<AiError | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      ctrl.current?.abort();
    };
  }, []);

  const exec = useCallback(async <T>(job: (signal: AbortSignal) => Promise<T>): Promise<T | null> => {
    const c = new AbortController();
    ctrl.current?.abort();
    ctrl.current = c;
    setStatus('running');
    try {
      const out = await job(c.signal);
      return c.signal.aborted ? null : out;
    } catch (e) {
      const err = toAiError(e);
      if (alive.current && err.kind !== 'aborted' && !c.signal.aborted) setError(err);
      return null;
    } finally {
      if (ctrl.current === c) ctrl.current = null;
      if (alive.current) setStatus('idle');
    }
  }, []);

  const run = useCallback(
    async <T>(req: AiRequest, validate: (raw: unknown) => T): Promise<T | null> => {
      setError(null);
      setStatus('confirm');
      const ok = await confirmSend(req, destinationLabel());
      if (!ok) {
        if (alive.current) setStatus('idle');
        return null;
      }
      return exec((signal) => runStructured(req, validate, signal));
    },
    [exec],
  );

  const runLocal = useCallback(
    <T>(job: (signal: AbortSignal) => Promise<T>) => {
      setError(null);
      return exec(job);
    },
    [exec],
  );

  return {
    status,
    error,
    run,
    runLocal,
    cancel: () => ctrl.current?.abort(),
    clearError: () => setError(null),
  };
}
