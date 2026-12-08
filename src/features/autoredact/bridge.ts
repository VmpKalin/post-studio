/**
 * Tiny link between the always-loaded tool definition (index.ts) and its lazily loaded behavior
 * (run.ts sets `toolImpl.current` when it loads, before the tool can be activated).
 */
import type { EditorTool } from '@/plugins/registry';

export const AUTOREDACT_TOOL_ID = 'autoredact';

export const toolImpl: { current: Partial<EditorTool> | null } = { current: null };
