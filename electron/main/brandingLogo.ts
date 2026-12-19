import type { BrandingLogo } from '../shared/ipc';
import type { BrandingLogoImage } from './backendClient';

export interface BrandingLogoFetcher {
  fetchBrandingLogo(logoUrl: string): Promise<BrandingLogoImage | null>;
}

export interface BrandingLogoProvider {
  get(logoUrl: string | null | undefined): BrandingLogo | null;
  ensure(logoUrl: string | null | undefined): Promise<BrandingLogo | null>;
}

export interface BrandingLogoStoreOptions {
  client: BrandingLogoFetcher;
  retryDelayMs?: number;
  now?: () => number;
  onLog?: (message: string) => void;
}

export const DEFAULT_BRANDING_LOGO_RETRY_MS = 20_000;

/** Versi logo dari `branding.logo_url`: parameter `v` bila ada, selain itu path+query. */
export function brandingLogoVersion(logoUrl: string | null | undefined): string | null {
  const trimmed = typeof logoUrl === 'string' ? logoUrl.trim() : '';
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, 'http://branding.invalid');
    const version = parsed.searchParams.get('v')?.trim();
    if (version) return version;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Cache logo branding per versi: versi sama tidak di-fetch ulang, versi baru
 * memicu fetch ulang, URL kosong menghapus logo, kegagalan dicoba lagi setelah
 * `retryDelayMs` (default 20 dtk, bukan tiap poll).
 */
export class BrandingLogoStore implements BrandingLogoProvider {
  private readonly client: BrandingLogoFetcher;
  private readonly retryDelayMs: number;
  private readonly now: () => number;
  private readonly onLog?: (message: string) => void;
  private current: BrandingLogo | null = null;
  private targetVersion: string | null = null;
  private inflight: { version: string; promise: Promise<BrandingLogo | null> } | null = null;
  private failedVersion: string | null = null;
  private retryNotBefore = 0;
  private loggedFailureVersion: string | null = null;

  constructor(options: BrandingLogoStoreOptions) {
    this.client = options.client;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_BRANDING_LOGO_RETRY_MS;
    this.now = options.now ?? Date.now;
    this.onLog = options.onLog;
  }

  get(logoUrl: string | null | undefined): BrandingLogo | null {
    const version = brandingLogoVersion(logoUrl);
    if (!version) return null;
    return this.current?.version === version ? this.current : null;
  }

  async ensure(logoUrl: string | null | undefined): Promise<BrandingLogo | null> {
    const version = brandingLogoVersion(logoUrl);
    if (!version) {
      this.current = null;
      this.targetVersion = null;
      this.failedVersion = null;
      this.retryNotBefore = 0;
      this.loggedFailureVersion = null;
      return null;
    }
    if (this.targetVersion !== version) {
      this.targetVersion = version;
      this.current = null;
      this.failedVersion = null;
      this.retryNotBefore = 0;
    } else if (this.current?.version === version) {
      return this.current;
    }
    if (this.inflight?.version === version) return this.inflight.promise;
    if (this.failedVersion === version && this.now() < this.retryNotBefore) return null;
    const promise = this.load((logoUrl ?? '').trim(), version);
    this.inflight = { version, promise };
    try {
      return await promise;
    } finally {
      if (this.inflight?.promise === promise) this.inflight = null;
    }
  }

  private async load(logoUrl: string, version: string): Promise<BrandingLogo | null> {
    let image: BrandingLogoImage | null = null;
    try {
      image = await this.client.fetchBrandingLogo(logoUrl);
    } catch {
      image = null;
    }
    if (this.targetVersion !== version) return null;
    if (!image) {
      this.failedVersion = version;
      this.retryNotBefore = this.now() + this.retryDelayMs;
      if (this.loggedFailureVersion !== version) {
        this.loggedFailureVersion = version;
        const seconds = Math.max(1, Math.round(this.retryDelayMs / 1000));
        this.onLog?.(`logo branding gagal dimuat; coba lagi setelah ${seconds} dtk`);
      }
      return null;
    }
    this.current = { version, dataUrl: image.dataUrl };
    this.failedVersion = null;
    this.retryNotBefore = 0;
    this.loggedFailureVersion = null;
    return this.current;
  }
}
