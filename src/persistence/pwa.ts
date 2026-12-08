/** Service worker registration (production only) with friendly toasts. */
import { editor } from '@/core/store';
import { t } from '@/i18n';

let started = false;

export async function startPwa(): Promise<void> {
  if (started || !import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator))
    return;
  started = true;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({
      immediate: true,
      onOfflineReady() {
        editor().toast(t('io.pwa.offlineReady'), 'success');
      },
      onNeedRefresh() {
        editor().toast(t('io.pwa.updateReady'), 'info');
      },
      onRegisterError() {
        /* offline support is optional: stay quiet */
      },
    });
  } catch {
    /* ignore: offline support is optional */
  }
}
