/** Duration, fps and loop of the active artboard's timeline (creates the timeline on first edit). */
import { Timer } from 'lucide-react';
import { activeArtboard, useEditor } from '@/core/store';
import type { Timeline } from '@/core/types';
import { useT } from '@/i18n';
import { applyAnim } from '@/animation/playback';
import { FPS_OPTIONS, MAX_DURATION, MIN_DURATION, defaultTimeline, timelineOf } from '@/animation/presets';
import { NumberField, Select, Toggle } from '@/ui/controls';

export function setTimeline(abId: string, patch: Partial<Timeline>, label: string, mergeKey?: string): void {
  applyAnim(
    label,
    (d) => {
      const ab = d.artboards.find((a) => a.id === abId);
      if (!ab) return;
      ab.timeline = { ...defaultTimeline(), ...ab.timeline, ...patch };
    },
    mergeKey,
  );
}

export function TimelineSettings({ inline }: { inline?: boolean }) {
  const t = useT();
  const ab = useEditor((s) => activeArtboard(s));
  const tl = timelineOf(ab);
  return (
    <div className={inline ? 'ps-anim-tlset ps-anim-tlset--inline' : 'ps-anim-tlset'}>
      <div className="ps-anim-tlset__num" title={t('animation.timeline.duration')}>
        <NumberField
          label={<Timer size={13} />}
          name={t('animation.timeline.duration')}
          value={tl.duration}
          scale={0.001}
          precision={1}
          step={0.5}
          min={MIN_DURATION / 1000}
          max={MAX_DURATION / 1000}
          unit={t('animation.units.s')}
          onChange={(v) =>
            setTimeline(
              ab.id,
              { duration: Math.round(v) },
              t('animation.timeline.duration'),
              `tl:${ab.id}:dur`,
            )
          }
        />
      </div>
      <Select
        label={t('animation.timeline.fps')}
        value={tl.fps}
        options={FPS_OPTIONS.map((f) => ({ value: f, label: `${f} fps` }))}
        onChange={(v) => setTimeline(ab.id, { fps: v }, t('animation.timeline.fps'))}
        className="ps-anim-tlset__fps"
      />
      <Toggle
        label={t('animation.timeline.loop')}
        checked={tl.loop}
        onChange={(v) => setTimeline(ab.id, { loop: v }, t('animation.timeline.loop'))}
      />
    </div>
  );
}
