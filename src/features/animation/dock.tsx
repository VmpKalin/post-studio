/** Bottom panel slot: renders the (lazy) timeline only while it is open. Collapsed by default. */
import { lazy, Suspense } from 'react';
import { useAnimUi } from '@/animation/state';

const TimelinePanel = lazy(() => import('./TimelinePanel'));

export function TimelineDock() {
  const open = useAnimUi((s) => s.open);
  if (!open) return null;
  return (
    <Suspense fallback={<div className="ps-anim-dock-placeholder" style={{ height: 168 }} />}>
      <TimelinePanel />
    </Suspense>
  );
}
