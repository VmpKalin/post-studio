import { Fragment, lazy, Suspense, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { useEditor } from '@/core/store';
import { listTools, type EditorTool } from '@/plugins/registry';
import { useT } from '@/i18n';
import { Popover, Tooltip, usePopover, withKeys } from './controls';
import { registerToolShortcuts } from './shortcuts';
import './Toolbar.css';

const StickerPicker = lazy(() => import('./toolbar/StickerPicker'));

const GROUP_ORDER: EditorTool['group'][] = ['select', 'draw', 'annotate', 'redact', 'insert'];

function useToolGroups(): EditorTool[][] {
  return useMemo(() => {
    const tools = listTools().filter((x) => !x.hidden);
    return GROUP_ORDER.map((g) => tools.filter((x) => x.group === g)).filter((g) => g.length > 0);
  }, []);
}

function InsertButton() {
  const t = useT();
  const pop = usePopover();
  return (
    <>
      <Tooltip label={t('ui.stickers.insert')} side="right">
        <button
          ref={pop.anchor}
          type="button"
          className="ps-ui-tool"
          aria-label={t('ui.stickers.insert')}
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <Plus size={19} />
        </button>
      </Tooltip>
      <Popover
        open={pop.open}
        onClose={pop.close}
        anchor={pop.anchor}
        placement="right-start"
        label={t('ui.stickers.title')}
        className="ps-ui-stickers__pop"
      >
        <Suspense fallback={<p className="ps-ui-stickers__empty">{t('ui.common.loading')}</p>}>
          {pop.open && <StickerPicker onDone={pop.close} />}
        </Suspense>
      </Popover>
    </>
  );
}

/** Left tool rail: registered tools grouped with separators, plus the insert (stickers) button. */
export function Toolbar() {
  const t = useT();
  const groups = useToolGroups();
  const active = useEditor((s) => s.activeToolId);
  const setTool = useEditor((s) => s.setTool);

  useEffect(() => registerToolShortcuts(), []);

  return (
    <div
      className="ps-ui-toolbar"
      role="toolbar"
      aria-label={t('ui.toolbar.label')}
      aria-orientation="vertical"
    >
      {groups.map((g, gi) => (
        <Fragment key={g[0]!.group}>
          {gi > 0 && <div className="ps-ui-toolbar__sep" role="separator" />}
          {g.map((tool) => {
            const Icon = tool.icon;
            const label = t(tool.labelKey);
            return (
              <Tooltip key={tool.id} label={label} keys={tool.shortcut} side="right">
                <button
                  type="button"
                  className="ps-ui-tool"
                  aria-label={withKeys(label, tool.shortcut)}
                  aria-pressed={active === tool.id}
                  onClick={() => setTool(tool.id)}
                >
                  <Icon size={19} aria-hidden="true" />
                </button>
              </Tooltip>
            );
          })}
        </Fragment>
      ))}
      {groups.length > 0 && <div className="ps-ui-toolbar__sep" role="separator" />}
      <InsertButton />
    </div>
  );
}
