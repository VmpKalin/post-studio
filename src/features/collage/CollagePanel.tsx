import { useEffect, useRef, useState } from 'react';
import {
  Lock,
  LockOpen,
  Shuffle,
  Star,
  RefreshCw,
  GalleryHorizontal,
  RectangleHorizontal,
  ScanFace,
} from 'lucide-react';
import { getProxy, onAssetsChanged } from '@/core/assets';
import { imageAssets } from '@/core/doc';
import { activeArtboard, useEditor } from '@/core/store';
import type { Id } from '@/core/types';
import type { LayoutCandidate } from '@/plugins/registry';
import { useT } from '@/i18n';
import { cellCrop } from '@/collage/apply';
import {
  applyVariant,
  detectFacesForCollage,
  initCollage,
  makeCarousel,
  makePanorama,
  photosFor,
  regenerate,
  setHero,
  setOption,
  shufflePhotos,
  swapPhotos,
  toggleLock,
  togglePhoto,
  useCollage,
} from './model';
import './collage.css';
import '../autoredact/autoredact.css';

function useAssetsTick(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => onAssetsChanged(() => setTick((x) => x + 1)), []);
  return tick;
}

function AssetThumb({ assetId, size = 56 }: { assetId: Id; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tick = useAssetsTick();
  useEffect(() => {
    const c = ref.current;
    const bmp = getProxy(assetId);
    if (!c || !bmp) return;
    const dpr = devicePixelRatio || 1;
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    const s = Math.max(c.width / bmp.width, c.height / bmp.height);
    ctx.drawImage(
      bmp,
      (c.width - bmp.width * s) / 2,
      (c.height - bmp.height * s) / 2,
      bmp.width * s,
      bmp.height * s,
    );
  }, [assetId, size, tick]);
  return <canvas ref={ref} className="ps-cl-thumb" style={{ width: size, height: size }} />;
}

function VariantPreview({ v, index, active }: { v: LayoutCandidate; index: number; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tick = useAssetsTick();
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => activeArtboard(s));
  const assetIds = useCollage((s) => s.assetIds);
  const radius = useCollage((s) => s.radius);
  const bg = useCollage((s) => s.background);
  const t = useT();
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const W = 120;
    const H = Math.round((W * ab.height) / ab.width);
    const dpr = devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    c.style.width = `${W}px`;
    c.style.height = `${H}px`;
    const ctx = c.getContext('2d')!;
    const s = (W * dpr) / ab.width;
    ctx.fillStyle = bg.type === 'solid' ? bg.color : '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    const photos = photosFor(doc, assetIds);
    for (const cell of v.cells) {
      const p = photos[cell.photo];
      if (!p) continue;
      const r = cell.rect;
      ctx.save();
      ctx.translate((r.x + r.width / 2) * s, (r.y + r.height / 2) * s);
      ctx.rotate(((cell.rotation ?? 0) * Math.PI) / 180);
      ctx.beginPath();
      ctx.roundRect((-r.width / 2) * s, (-r.height / 2) * s, r.width * s, r.height * s, radius * s);
      ctx.clip();
      const bmp = getProxy(p.assetId);
      if (bmp) {
        const crop =
          v.generatorId === 'polaroid' ? { x: 0, y: 0, width: 1, height: 1 } : cellCrop(p, r.width, r.height);
        ctx.drawImage(
          bmp,
          crop.x * bmp.width,
          crop.y * bmp.height,
          crop.width * bmp.width,
          crop.height * bmp.height,
          (-r.width / 2) * s,
          (-r.height / 2) * s,
          r.width * s,
          r.height * s,
        );
      } else {
        ctx.fillStyle = '#c8ccd4';
        ctx.fill();
      }
      ctx.restore();
    }
  }, [v, doc, ab.width, ab.height, assetIds, radius, bg, tick]);
  return (
    <button
      type="button"
      className="ps-cl-variant"
      aria-pressed={active}
      onClick={() => applyVariant(index)}
      title={t(`collage.layouts.${v.generatorId}`)}
      data-testid={`collage-variant-${index}`}
    >
      <canvas ref={ref} />
      <span>{t(`collage.layouts.${v.generatorId}`)}</span>
    </button>
  );
}

export default function CollagePanel() {
  const t = useT();
  const doc = useEditor((s) => s.doc);
  const abId = useEditor((s) => s.activeArtboardId);
  const abW = useEditor((s) => activeArtboard(s).width);
  const abH = useEditor((s) => activeArtboard(s).height);
  const st = useCollage();
  const [dragId, setDragId] = useState<Id | null>(null);
  const [slides, setSlides] = useState(3);
  const [title, setTitle] = useState('');
  const [cta, setCta] = useState('');
  const allAssets = imageAssets(doc).map((a) => a.id);

  useEffect(() => {
    initCollage();
  }, [abId]);

  useEffect(() => {
    regenerate();
  }, [abW, abH]);

  const hero = st.heroAssetId ?? st.suggestedHeroAssetId;

  if (allAssets.length < 2) {
    return <p className="ps-cl-hint">{t('collage.needPhotos')}</p>;
  }

  return (
    <div className="ps-cl">
      <div className="ps-cl-head">
        <span className="ps-label">{t('collage.photos', { count: st.assetIds.length })}</span>
        {st.analyzing && <span className="ps-cl-busy">{t('collage.analyzing')}</span>}
      </div>
      <div className="ps-ar-collage">
        {st.facesUsed ? (
          <span>
            <ScanFace size={12} aria-hidden="true" /> {t('autoredact.collage.facesOn')}
          </span>
        ) : (
          <button
            type="button"
            className="ps-btn ps-btn--ghost"
            disabled={st.analyzing}
            onClick={() => void detectFacesForCollage()}
            data-testid="collage-detect-faces"
          >
            <ScanFace size={14} aria-hidden="true" />
            {t('autoredact.collage.detectFaces')}
          </button>
        )}
      </div>
      <div className="ps-cl-photos" role="list">
        {allAssets.map((id) => {
          const on = st.assetIds.includes(id);
          return (
            <div
              key={id}
              role="listitem"
              className={`ps-cl-photo${on ? ' is-on' : ''}${dragId === id ? ' is-drag' : ''}`}
              draggable={on}
              onDragStart={(e) => {
                setDragId(id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => on && dragId && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId && dragId !== id) swapPhotos(dragId, id);
                setDragId(null);
              }}
              onDragEnd={() => setDragId(null)}
            >
              <button
                type="button"
                className="ps-cl-photo__pick"
                onClick={() => togglePhoto(id)}
                aria-pressed={on}
                title={on ? t('collage.exclude') : t('collage.include')}
              >
                <AssetThumb assetId={id} />
              </button>
              {on && (
                <div className="ps-cl-photo__tools">
                  <button
                    type="button"
                    className={`ps-cl-mini${hero === id ? ' is-active' : ''}`}
                    title={hero === id && !st.heroAssetId ? t('collage.heroAuto') : t('collage.makeHero')}
                    aria-label={t('collage.makeHero')}
                    onClick={() => setHero(st.heroAssetId === id ? null : id)}
                  >
                    <Star size={12} />
                  </button>
                  <button
                    type="button"
                    className={`ps-cl-mini${st.locked.includes(id) ? ' is-active' : ''}`}
                    title={t('collage.lock')}
                    aria-label={t('collage.lock')}
                    onClick={() => toggleLock(id)}
                  >
                    {st.locked.includes(id) ? <Lock size={12} /> : <LockOpen size={12} />}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="ps-cl-hint">{t('collage.dragHint')}</p>

      <div className="ps-cl-head">
        <span className="ps-label">{t('collage.variants')}</span>
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          onClick={shufflePhotos}
          title={t('collage.shuffle')}
          aria-label={t('collage.shuffle')}
        >
          <Shuffle size={16} />
        </button>
        <button
          type="button"
          className="ps-btn ps-btn--ghost ps-btn--icon"
          onClick={regenerate}
          title={t('collage.regenerate')}
          aria-label={t('collage.regenerate')}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className="ps-cl-variants">
        {st.variants.map((v, i) => (
          <VariantPreview
            key={`${st.seed}-${i}-${v.generatorId}`}
            v={v}
            index={i}
            active={st.selectedVariant === i}
          />
        ))}
      </div>

      <div className="ps-cl-controls">
        <label className="ps-cl-field">
          <span className="ps-label">{t('collage.gap')}</span>
          <input
            type="range"
            min={0}
            max={80}
            value={st.gap}
            onChange={(e) => setOption({ gap: +e.target.value })}
          />
          <span className="ps-cl-val">{st.gap}</span>
        </label>
        <label className="ps-cl-field">
          <span className="ps-label">{t('collage.padding')}</span>
          <input
            type="range"
            min={0}
            max={160}
            value={st.padding}
            onChange={(e) => setOption({ padding: +e.target.value })}
          />
          <span className="ps-cl-val">{st.padding}</span>
        </label>
        <label className="ps-cl-field">
          <span className="ps-label">{t('collage.radius')}</span>
          <input
            type="range"
            min={0}
            max={80}
            value={st.radius}
            onChange={(e) => setOption({ radius: +e.target.value })}
          />
          <span className="ps-cl-val">{st.radius}</span>
        </label>
        <label className="ps-cl-field">
          <span className="ps-label">{t('collage.background')}</span>
          <input
            type="color"
            value={st.background.type === 'solid' ? st.background.color : '#ffffff'}
            onChange={(e) => setOption({ background: { type: 'solid', color: e.target.value } })}
          />
        </label>
      </div>

      <details className="ps-cl-more">
        <summary>
          <GalleryHorizontal size={14} /> {t('collage.carousel')}
        </summary>
        <label className="ps-cl-field">
          <span className="ps-label">{t('collage.slides')}</span>
          <input
            type="number"
            className="ps-input"
            min={1}
            max={10}
            value={slides}
            onChange={(e) => setSlides(+e.target.value || 1)}
          />
        </label>
        <input
          className="ps-input ps-cl-wide"
          placeholder={t('collage.coverTitle')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="ps-input ps-cl-wide"
          placeholder={t('collage.ctaText')}
          value={cta}
          onChange={(e) => setCta(e.target.value)}
        />
        <button
          type="button"
          className="ps-btn ps-btn--primary ps-cl-wide"
          onClick={() => makeCarousel({ slides, title, cta, cover: true, ctaSlide: true })}
        >
          {t('collage.makeCarousel')}
        </button>
      </details>

      <details className="ps-cl-more">
        <summary>
          <RectangleHorizontal size={14} /> {t('collage.panorama')}
        </summary>
        <p className="ps-cl-hint">{t('collage.panoramaHint')}</p>
        <div className="ps-cl-photos">
          {allAssets.map((id) => (
            <button
              key={id}
              type="button"
              className="ps-cl-photo__pick"
              onClick={() => makePanorama(id, slides)}
              title={t('collage.panoramaFrom')}
            >
              <AssetThumb assetId={id} size={48} />
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}
