import { useEffect, useMemo, useRef, useState } from 'react';
import { activeArtboard, useEditor } from '@/core/store';
import { resolveBrandTheme, type BrandKit, type BrandTheme } from '@/templates/brand';
import type { TargetSize } from '@/templates/engine';
import { loadBrandKit, loadTheme, TempAssets } from '../runtime';

/** Brand theme for previews: resolved synchronously, then again once the logo is loaded. */
export function useBrandTheme(kit?: BrandKit): BrandTheme {
  const handle = useEditor((s) => s.doc.settings.handle);
  const [theme, setTheme] = useState<BrandTheme>(() => resolveBrandTheme(kit ?? loadBrandKit(), { handle }));
  useEffect(() => {
    let alive = true;
    const k = kit ?? loadBrandKit();
    setTheme(resolveBrandTheme(k, { handle }));
    void loadTheme({ persist: false, kit: k }).then((th) => {
      if (alive) setTheme(th);
    });
    return () => {
      alive = false;
    };
  }, [kit, handle]);
  return theme;
}

/** Temporary assets owned by a dialog; all released when it closes. */
export function useTempAssets(): TempAssets {
  const ref = useRef<TempAssets | null>(null);
  if (!ref.current) ref.current = new TempAssets();
  useEffect(() => {
    const temp = ref.current!;
    return () => temp.release();
  }, []);
  return ref.current;
}

export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** Size of the active artboard as a build target. */
export function useActiveSize(): TargetSize {
  const formatId = useEditor((s) => activeArtboard(s).formatId);
  const width = useEditor((s) => activeArtboard(s).width);
  const height = useEditor((s) => activeArtboard(s).height);
  return useMemo(() => ({ formatId, width, height }), [formatId, width, height]);
}
