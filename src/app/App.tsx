import { lazy, Suspense, useEffect } from 'react';
import { useEditor } from '@/core/store';
import { installShortcutHandler } from '@/core/shortcuts';
import { TopBar } from '@/ui/TopBar';
import { Toolbar } from '@/ui/Toolbar';
import { Sidebar } from '@/ui/Sidebar';
import { ArtboardStrip } from '@/ui/ArtboardStrip';
import { Toasts } from '@/ui/Toasts';
import { CanvasView } from '@/editor/CanvasView';
import { ImportLayer } from '@/ui/import/ImportLayer';
import { getDialog, listBottomPanels } from '@/plugins/registry';
import { ModelConsentHost } from '@/smart/ml/ModelConsentHost';

const ExportDialog = lazy(() => import('@/ui/dialogs/ExportDialog'));
const ProjectsDialog = lazy(() => import('@/ui/dialogs/ProjectsDialog'));
const ShortcutSheet = lazy(() => import('@/ui/dialogs/ShortcutSheet'));

function Dialogs() {
  const dialog = useEditor((s) => s.ui.dialog);
  const Registered = dialog ? getDialog(dialog)?.Component : undefined;
  return (
    <Suspense fallback={null}>
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'projects' && <ProjectsDialog />}
      {dialog === 'shortcuts' && <ShortcutSheet />}
      {Registered && <Registered />}
    </Suspense>
  );
}

/** Panels registered with registerBottomPanel, docked above the artboard strip. */
function BottomPanels() {
  return (
    <Suspense fallback={null}>
      {listBottomPanels().map(({ id, Component }) => (
        <Component key={id} />
      ))}
    </Suspense>
  );
}

export function App() {
  const theme = useEditor((s) => s.ui.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => installShortcutHandler(), []);

  return (
    <div className="ps-app">
      <header className="ps-top">
        <TopBar />
      </header>
      <nav className="ps-tools">
        <Toolbar />
      </nav>
      <main className="ps-canvas">
        <CanvasView />
        <ImportLayer />
      </main>
      <section className="ps-strip">
        <BottomPanels />
        <ArtboardStrip />
      </section>
      <aside className="ps-side">
        <Sidebar />
      </aside>
      <Dialogs />
      <ModelConsentHost />
      <Toasts />
    </div>
  );
}
