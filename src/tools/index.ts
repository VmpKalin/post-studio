/** Registers the built-in canvas tools. Adding a tool = one folder in src/tools + one line here. */
import { registerShortcut } from '@/core/shortcuts';
import { useEditor } from '@/core/store';
import { registerTool, type EditorTool } from '@/plugins/registry';
import { registerEditShortcuts } from '@/editor/actions';
import { registerViewShortcuts } from '@/editor/viewport';
import { selectTool } from './select';
import { handTool } from './hand';
import { cropTool } from './crop';
import { textTool } from './text';
import { rectTool } from './rect';
import { ellipseTool } from './ellipse';
import { lineTool } from './line';
import { arrowTool } from './arrow';
import { penTool } from './pen';
import { highlighterTool } from './highlighter';
import { badgeTool } from './badge';
import { blurTool } from './blur';
import { pixelateTool } from './pixelate';
import { redactTool } from './redact';

export const BUILTIN_TOOLS: EditorTool[] = [
  selectTool,
  handTool,
  cropTool,
  textTool,
  rectTool,
  ellipseTool,
  lineTool,
  arrowTool,
  penTool,
  highlighterTool,
  badgeTool,
  blurTool,
  pixelateTool,
  redactTool,
];

let done = false;

export function registerBuiltinTools(): void {
  if (done) return;
  done = true;
  for (const tool of BUILTIN_TOOLS) {
    registerTool(tool);
    if (tool.shortcut) {
      registerShortcut({
        id: `tool.${tool.id}`,
        keys: [tool.shortcut],
        labelKey: tool.labelKey,
        groupKey: 'shortcutGroups.tools',
        run: () => {
          const s = useEditor.getState();
          if (s.ui.dialog) return false;
          s.setTool(tool.id);
        },
      });
    }
  }
  registerEditShortcuts();
  registerViewShortcuts();
}
