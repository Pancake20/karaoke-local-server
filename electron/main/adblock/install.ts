import type { Session } from 'electron';
import { createMatcher, type AdblockMatcher } from './matcher';
import { ALLOW_RULES, BLOCK_RULES } from './rules';

export interface AdblockInstallResult {
  matcher: AdblockMatcher;
  stats: { blocked: number };
}

export function installAdblocker(session: Session): AdblockInstallResult {
  const matcher = createMatcher(BLOCK_RULES, ALLOW_RULES);
  const stats = { blocked: 0 };
  let logged = 0;

  const filter = { urls: ['http://*/*', 'https://*/*'] };

  session.webRequest.onBeforeRequest(filter, (details, callback) => {
    if (matcher.shouldBlock(details.url)) {
      stats.blocked += 1;
      if (stats.blocked <= 5 || stats.blocked - logged >= 50) {
        logged = stats.blocked;
        console.log(`[adblock] blokir ${details.url.slice(0, 160)}`);
      }
      callback({ cancel: true });
      return;
    }
    callback({});
  });

  session.webRequest.onHeadersReceived(filter, (details, callback) => {
    if (matcher.shouldBlock(details.url)) {
      stats.blocked += 1;
      callback({ cancel: true });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });

  console.log(
    `[adblock] dimuat: ${matcher.blockRuleCount} aturan blokir, ${matcher.allowRuleCount} aturan izin`,
  );

  return { matcher, stats };
}
