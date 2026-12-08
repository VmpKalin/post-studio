/** Brand kit ('brand-kit' dialog): handle, logo, fonts, palette and frame style, with a live preview. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Minus, Plus, X } from 'lucide-react';
import { getAssetBlob, hasAsset, registerAsset } from '@/core/assets';
import { FONT_FAMILIES } from '@/core/fonts';
import { editor, useEditor } from '@/core/store';
import type { AssetMeta } from '@/core/types';
import { useT } from '@/i18n';
import {
  DEFAULT_BRAND_KIT,
  FRAME_STYLE_IDS,
  PALETTE_MAX,
  PALETTE_MIN,
  resolveBrandTheme,
  type BrandKit,
  type FrameStyleId,
} from '@/templates/brand';
import { getBuiltinTemplate } from '@/templates/builtins';
import { EMPTY_CONTENT } from '@/templates/types';
import { IMAGE_ACCEPT } from '@/ui/import/importFlow';
import { ColorField, Dialog, Segmented, Select } from '@/ui/controls';
import { applyBrandToCurrentPost, describeLogo, loadBrandKit, loadTheme, saveBrandKit } from '../runtime';
import { useObjectUrl } from './hooks';
import { ScratchPreview } from './ScratchPreview';
import { safeScratch } from './scratch';
import './templates.css';

const PREVIEW_TEMPLATES = ['quote', 'stat', 'code'];

export default function BrandKitDialog() {
  const t = useT();
  const docHandle = useEditor((s) => s.doc.settings.handle);
  const [kit, setKit] = useState<BrandKit>(() => {
    const k = loadBrandKit();
    return k.enabled || k.handle ? k : { ...k, handle: docHandle };
  });
  /** undefined = logo unchanged, null = removed, Blob = new logo. */
  const [logoBlob, setLogoBlob] = useState<Blob | null | undefined>(undefined);
  const [logoMeta, setLogoMeta] = useState<AssetMeta | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const logoUrl = useObjectUrl(logoBlob ?? null);
  const [storedLogoUrl, setStoredLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    void loadTheme({ persist: false }).then((th) => {
      if (!alive || !th.logo) return;
      setLogoMeta(th.logo);
      const blob = getAssetBlob(th.logo.id);
      if (blob && alive) {
        url = URL.createObjectURL(blob);
        setStoredLogoUrl(url);
      }
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, []);

  const theme = useMemo(
    () => resolveBrandTheme(kit, { logo: logoMeta, handle: docHandle }),
    [kit, logoMeta, docHandle],
  );
  const previews = useMemo(
    () =>
      PREVIEW_TEMPLATES.map((id) => {
        const spec = getBuiltinTemplate(id)!;
        return { id, built: safeScratch(spec, { formatId: 'ig-square' }, theme, EMPTY_CONTENT) };
      }),
    [theme],
  );

  const patch = (p: Partial<BrandKit>) => setKit((k) => ({ ...k, ...p }));
  const setColor = (i: number, c: string) => patch({ palette: kit.palette.map((x, j) => (j === i ? c : x)) });

  const pickLogo = async (file: File) => {
    try {
      const logo = await describeLogo(file);
      const meta: AssetMeta = {
        id: `brandlogo-${logo.stamp}`,
        name: logo.name,
        mime: logo.mime,
        width: logo.width,
        height: logo.height,
        bytes: logo.bytes,
      };
      if (!hasAsset(meta.id)) registerAsset(meta, file);
      setLogoMeta(meta);
      setLogoBlob(file);
      patch({ logo });
    } catch {
      editor().toast(t('templates.brand.logoFailed'), 'error');
    }
  };

  const save = async (): Promise<boolean> => {
    setBusy(true);
    try {
      const ok = await saveBrandKit(kit, logoBlob);
      setLogoBlob(undefined);
      editor().toast(
        t(ok ? 'templates.brand.saved' : 'templates.gallery.storageUnavailable'),
        ok ? 'success' : 'error',
      );
      return ok;
    } catch {
      editor().toast(t('templates.gallery.storageUnavailable'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const shownLogo = logoBlob === null ? null : (logoUrl ?? (kit.logo ? storedLogoUrl : null));
  const fontOptions = FONT_FAMILIES.map((f) => ({ value: f.id, label: f.label }));
  const roles = ['fontTitle', 'fontBody', 'fontCode'] as const;
  const fontKeys = ['title', 'body', 'code'] as const;

  return (
    <Dialog
      title={t('templates.brand.title')}
      width={940}
      onClose={() => editor().setUi({ dialog: null })}
      footer={
        <>
          <button
            type="button"
            className="ps-btn ps-btn--ghost"
            onClick={() => {
              setKit({ ...DEFAULT_BRAND_KIT, handle: kit.handle, logo: null });
              setLogoBlob(null);
              setLogoMeta(null);
            }}
          >
            {t('templates.brand.reset')}
          </button>
          <span className="ps-tpl-spacer" />
          <button
            type="button"
            className="ps-btn"
            disabled={busy}
            onClick={() =>
              void save().then((ok) => {
                if (ok) return applyBrandToCurrentPost(kit);
              })
            }
            data-testid="brand-apply"
          >
            {t('templates.brand.applyToPost')}
          </button>
          <button
            type="button"
            className="ps-btn ps-btn--primary"
            disabled={busy}
            onClick={() => void save().then((ok) => ok && editor().setUi({ dialog: null }))}
            data-testid="brand-save"
          >
            {t('templates.brand.save')}
          </button>
        </>
      }
    >
      <div className="ps-tpl-fill">
        <div className="ps-tpl-fill__form ps-tpl-form">
          <p className="ps-tpl-muted">{t('templates.brand.intro')}</p>
          <label className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.brand.handle')}</span>
            <input
              className="ps-input"
              value={kit.handle}
              placeholder={t('templates.brand.handlePlaceholder')}
              maxLength={80}
              data-autofocus
              onChange={(e) => patch({ handle: e.target.value })}
              data-testid="brand-handle"
            />
          </label>
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.brand.logo')}</span>
            <div className="ps-tpl-photo">
              {shownLogo ? (
                <img className="ps-tpl-photo__thumb ps-tpl-photo__thumb--logo" src={shownLogo} alt="" />
              ) : (
                <span className="ps-tpl-photo__thumb ps-tpl-photo__thumb--empty" />
              )}
              <button type="button" className="ps-btn" onClick={() => fileInput.current?.click()}>
                <ImagePlus size={16} aria-hidden="true" />
                {t('templates.brand.pickLogo')}
              </button>
              {kit.logo && (
                <button
                  type="button"
                  className="ps-btn ps-btn--ghost ps-btn--icon"
                  aria-label={t('templates.brand.removeLogo')}
                  title={t('templates.brand.removeLogo')}
                  onClick={() => {
                    patch({ logo: null });
                    setLogoBlob(null);
                    setLogoMeta(null);
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
              <input
                ref={fileInput}
                type="file"
                accept={IMAGE_ACCEPT}
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void pickLogo(f);
                }}
              />
            </div>
          </div>
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.brand.fonts')}</span>
            <div className="ps-tpl-row">
              {fontKeys.map((k, i) => (
                <label key={k} className="ps-tpl-field">
                  <span className="ps-tpl-field__hint">{t(`templates.brand.${roles[i]}`)}</span>
                  <Select
                    label={t(`templates.brand.${roles[i]}`)}
                    value={kit.fonts[k]}
                    options={fontOptions}
                    onChange={(v) => patch({ fonts: { ...kit.fonts, [k]: v } })}
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.brand.palette')}</span>
            <div className="ps-tpl-palette">
              {kit.palette.map((c, i) => (
                <div key={i} className="ps-tpl-palette__item">
                  <span className="ps-tpl-field__hint">{t(`templates.brand.paletteRoles.${i}`)}</span>
                  <ColorField
                    label={t(`templates.brand.paletteRoles.${i}`)}
                    value={c}
                    allowAlpha={false}
                    onChange={(v) => setColor(i, v)}
                  />
                </div>
              ))}
              <div className="ps-tpl-palette__buttons">
                <button
                  type="button"
                  className="ps-btn ps-btn--ghost ps-btn--icon"
                  disabled={kit.palette.length >= PALETTE_MAX}
                  aria-label={t('templates.brand.addColor')}
                  title={t('templates.brand.addColor')}
                  onClick={() =>
                    patch({
                      palette: [...kit.palette, DEFAULT_BRAND_KIT.palette[kit.palette.length] ?? '#888888'],
                    })
                  }
                >
                  <Plus size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ps-btn ps-btn--ghost ps-btn--icon"
                  disabled={kit.palette.length <= PALETTE_MIN}
                  aria-label={t('templates.brand.removeColor')}
                  title={t('templates.brand.removeColor')}
                  onClick={() => patch({ palette: kit.palette.slice(0, -1) })}
                >
                  <Minus size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          <div className="ps-tpl-field">
            <span className="ps-tpl-field__label">{t('templates.brand.frame')}</span>
            <Segmented
              label={t('templates.brand.frame')}
              value={kit.frameStyle}
              options={FRAME_STYLE_IDS.map((id) => ({
                value: id,
                label: t(`templates.brand.frameStyles.${id}`),
              }))}
              onChange={(v: FrameStyleId) => patch({ frameStyle: v })}
            />
          </div>
        </div>
        <div className="ps-tpl-fill__preview">
          <span className="ps-tpl-field__label">{t('templates.brand.preview')}</span>
          <div className="ps-tpl-brand-previews">
            {previews.map((p) => (
              <ScratchPreview
                key={p.id}
                doc={p.built?.doc ?? null}
                maxWidth={180}
                maxHeight={180}
                className="ps-tpl-shadow"
              />
            ))}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
