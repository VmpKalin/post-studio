/**
 * Sticker grid (lazy chunk). Uses the render module's sticker set so the preview is exactly what the
 * canvas draws, without pulling the whole lucide-react `icons` map into the bundle.
 */
import { createElement, useMemo, useState } from 'react';
import { STICKERS, stickerIconNode } from '@/render/stickers';
import { useT } from '@/i18n';
import { insertSticker } from '../commands';

export function StickerIcon({ id, size = 22 }: { id: string; size?: number }) {
  const node = stickerIconNode(id);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {node?.map(([tag, attrs], i) => {
        const { key: _key, ...rest } = attrs as Record<string, string | number | undefined>;
        return createElement(tag, { key: i, ...rest });
      })}
    </svg>
  );
}

export default function StickerPicker({
  onDone,
  onPick = insertSticker,
}: {
  onDone(): void;
  onPick?(id: string): void;
}) {
  const t = useT();
  const [q, setQ] = useState('');

  const items = useMemo(
    () => STICKERS.map((s) => ({ id: s.id, name: s.labelKey ? t(s.labelKey) : s.id.replace(/-/g, ' ') })),
    [t],
  );
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((x) => !s || x.id.includes(s) || x.name.toLowerCase().includes(s));
  }, [items, q]);

  return (
    <div className="ps-ui-stickers">
      <input
        className="ps-input"
        type="search"
        data-autofocus=""
        placeholder={t('ui.stickers.search')}
        aria-label={t('ui.stickers.search')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="ps-ui-stickers__grid" role="list">
        {filtered.map((s) => (
          <div role="listitem" key={s.id}>
            <button
              type="button"
              className="ps-ui-stickers__item"
              aria-label={s.name}
              title={s.name}
              onClick={() => {
                onPick(s.id);
                onDone();
              }}
            >
              <StickerIcon id={s.id} />
            </button>
          </div>
        ))}
        {filtered.length === 0 && <p className="ps-ui-stickers__empty">{t('ui.stickers.empty')}</p>}
      </div>
    </div>
  );
}
