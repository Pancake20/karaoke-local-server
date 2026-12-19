// Preferensi keamanan view pemutar lokal (player.html). Dipisah dari
// playerView.ts agar dapat diuji tanpa memuat modul Electron.

export interface PlayerWebPreferences {
  contextIsolation: true;
  nodeIntegration: false;
  nodeIntegrationInWorker: false;
  nodeIntegrationInSubFrames: false;
  sandbox: true;
  spellcheck: false;
  devTools: boolean;
  webSecurity: true;
  backgroundThrottling: false;
  autoplayPolicy: 'no-user-gesture-required';
}

export function buildPlayerWebPreferences(isProduction: boolean): PlayerWebPreferences {
  return {
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    spellcheck: false,
    devTools: !isProduction,
    webSecurity: true,
    backgroundThrottling: false,
    autoplayPolicy: 'no-user-gesture-required',
  };
}
