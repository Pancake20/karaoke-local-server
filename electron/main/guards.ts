import type { WebContents } from 'electron';
import { classifyShortcut } from './kiosk';

export interface KioskGuardOptions {
  isProduction: boolean;
  isAllowedNavigation: (url: string) => boolean;
  confirmQuit: () => void;
  confirmResetPairing: () => void;
}

/**
 * Guard kiosk untuk satu WebContents: tolak popup, blokir navigasi keluar
 * allowlist, matikan webview/context menu, dan petakan shortcut darurat.
 */
export function installKioskGuards(contents: WebContents, options: KioskGuardOptions): void {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));

  contents.on('will-navigate', (details) => {
    if (!details.isMainFrame) return;
    if (options.isAllowedNavigation(details.url)) return;
    console.log(`[guard] navigasi diblokir: ${details.url.slice(0, 160)}`);
    details.preventDefault();
  });

  contents.on('will-redirect', (details) => {
    if (!details.isMainFrame) return;
    if (options.isAllowedNavigation(details.url)) return;
    console.log(`[guard] redirect diblokir: ${details.url.slice(0, 160)}`);
    details.preventDefault();
  });

  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  contents.on('context-menu', (event) => {
    event.preventDefault();
  });

  contents.on('devtools-opened', () => {
    if (options.isProduction) contents.closeDevTools();
  });

  contents.on('before-input-event', (event, input) => {
    const action = classifyShortcut(input, options.isProduction);
    if (action === 'allow') return;
    event.preventDefault();
    if (action === 'quit-confirm') {
      options.confirmQuit();
    } else if (action === 'reset-pairing-confirm') {
      options.confirmResetPairing();
    }
  });
}
