import { useMemo, useSyncExternalStore } from 'react';
import { aiVersion, getSettings, subscribeAi, type AiSettings } from '@/ai/keys';

/** Current AI settings; re-renders when settings or keys change. */
export function useAiSettings(): AiSettings {
  const v = useSyncExternalStore(subscribeAi, aiVersion, aiVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => getSettings(), [v]);
}
