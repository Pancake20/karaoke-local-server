// Aturan URL halaman pemutar lokal. Modul ini murni (tanpa Electron) agar
// mudah diuji. Halaman pemutar tidak pernah bernavigasi ke internet; satu-
// satunya halaman yang boleh dimuat adalah player.html lokal.

/** Navigasi yang diizinkan pada view pemutar: player.html lokal atau about:blank. */
export function isAllowedPlayerPageUrl(raw: string, playerPageUrl: string): boolean {
  if (raw === 'about:blank') return true;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'file:') return false;
  let allowed: URL;
  try {
    allowed = new URL(playerPageUrl);
  } catch {
    return false;
  }
  return url.href === allowed.href || url.href.startsWith(`${allowed.href}#`);
}
