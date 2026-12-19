import { describe, expect, it, vi } from 'vitest';
import {
  BrandingLogoStore,
  DEFAULT_BRANDING_LOGO_RETRY_MS,
  brandingLogoVersion,
  type BrandingLogoFetcher,
} from '../main/brandingLogo';

function imageResponse(mime: string, base64: string) {
  return { mimeType: mime, dataUrl: `data:${mime};base64,${base64}` };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('brandingLogoVersion', () => {
  it('memakai parameter v bila ada, selain itu path+query relatif', () => {
    expect(brandingLogoVersion('https://site.example/api/local/branding/logo?v=abc123')).toBe(
      'abc123',
    );
    expect(brandingLogoVersion('/api/local/branding/logo?v=def456')).toBe('def456');
    expect(brandingLogoVersion('/api/local/branding/logo')).toBe('/api/local/branding/logo');
    expect(brandingLogoVersion('/api/local/branding/logo?ts=7')).toBe(
      '/api/local/branding/logo?ts=7',
    );
    expect(brandingLogoVersion('')).toBeNull();
    expect(brandingLogoVersion('   ')).toBeNull();
    expect(brandingLogoVersion(null)).toBeNull();
    expect(brandingLogoVersion(undefined)).toBeNull();
  });
});

describe('BrandingLogoStore', () => {
  it('fetch sekali per versi dan tidak fetch ulang untuk logo_url yang sama', async () => {
    const fetchBrandingLogo = vi.fn(async () => imageResponse('image/png', 'QUJD'));
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const url = 'https://site.example/api/local/branding/logo?v=v1';

    await expect(store.ensure(url)).resolves.toEqual({
      version: 'v1',
      dataUrl: 'data:image/png;base64,QUJD',
    });
    expect(store.get(url)).toEqual({ version: 'v1', dataUrl: 'data:image/png;base64,QUJD' });

    await expect(store.ensure(url)).resolves.toEqual(store.get(url));
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(fetchBrandingLogo).toHaveBeenCalledWith(url);
  });

  it('fetch ulang saat versi berubah dan membuang logo lama', async () => {
    const fetchBrandingLogo = vi
      .fn<BrandingLogoFetcher['fetchBrandingLogo']>()
      .mockResolvedValueOnce(imageResponse('image/png', 'VjE='))
      .mockResolvedValueOnce(imageResponse('image/webp', 'VjI='));
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const v1 = '/api/local/branding/logo?v=v1';
    const v2 = '/api/local/branding/logo?v=v2';

    await store.ensure(v1);
    expect(store.get(v1)?.version).toBe('v1');

    const pending = store.ensure(v2);
    expect(store.get(v1)).toBeNull();
    expect(store.get(v2)).toBeNull();
    await expect(pending).resolves.toEqual({
      version: 'v2',
      dataUrl: 'data:image/webp;base64,VjI=',
    });
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(2);
    expect(store.get(v1)).toBeNull();
    expect(store.get(v2)?.version).toBe('v2');
  });

  it('clear logo saat logo_url kosong', async () => {
    const fetchBrandingLogo = vi.fn(async () => imageResponse('image/png', 'QUJD'));
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const url = '/api/local/branding/logo?v=v1';
    await store.ensure(url);
    expect(store.get(url)).not.toBeNull();

    await expect(store.ensure(null)).resolves.toBeNull();
    expect(store.get(url)).toBeNull();
    await expect(store.ensure('')).resolves.toBeNull();
    expect(store.get(url)).toBeNull();
  });

  it('gagal tidak melempar, retry ditahan minimal 20 dtk dan log hanya sekali per versi', async () => {
    let now = 1_000_000;
    const logs: string[] = [];
    const fetchBrandingLogo = vi.fn<BrandingLogoFetcher['fetchBrandingLogo']>();
    fetchBrandingLogo
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(imageResponse('image/png', 'T0s='));
    const store = new BrandingLogoStore({
      client: { fetchBrandingLogo },
      now: () => now,
      onLog: (message) => logs.push(message),
    });
    const url = '/api/local/branding/logo?v=v1';

    await expect(store.ensure(url)).resolves.toBeNull();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    expect(logs).toHaveLength(1);

    now += DEFAULT_BRANDING_LOGO_RETRY_MS - 1;
    await expect(store.ensure(url)).resolves.toBeNull();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);

    now += 1;
    await expect(store.ensure(url)).resolves.toBeNull();
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(2);
    expect(logs).toHaveLength(1);

    now += DEFAULT_BRANDING_LOGO_RETRY_MS;
    await expect(store.ensure(url)).resolves.toEqual({
      version: 'v1',
      dataUrl: 'data:image/png;base64,T0s=',
    });
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(3);
    expect(logs).toHaveLength(1);
  });

  it('menganggap fetcher yang melempar sebagai kegagalan biasa', async () => {
    const fetchBrandingLogo = vi.fn(async () => {
      throw new Error('boom');
    });
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    await expect(store.ensure('/api/local/branding/logo?v=v1')).resolves.toBeNull();
    expect(store.get('/api/local/branding/logo?v=v1')).toBeNull();
  });

  it('dedupe permintaan in-flight untuk versi yang sama', async () => {
    const pending = deferred<ReturnType<typeof imageResponse> | null>();
    const fetchBrandingLogo = vi.fn(() => pending.promise);
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });
    const url = '/api/local/branding/logo?v=v1';

    const first = store.ensure(url);
    const second = store.ensure(url);
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
    pending.resolve(imageResponse('image/png', 'QUJD'));
    await expect(Promise.all([first, second])).resolves.toEqual([
      { version: 'v1', dataUrl: 'data:image/png;base64,QUJD' },
      { version: 'v1', dataUrl: 'data:image/png;base64,QUJD' },
    ]);
    expect(fetchBrandingLogo).toHaveBeenCalledTimes(1);
  });

  it('hasil versi lama yang terlambat tidak menimpa versi terbaru', async () => {
    const oldRequest = deferred<ReturnType<typeof imageResponse> | null>();
    const newRequest = deferred<ReturnType<typeof imageResponse> | null>();
    const fetchBrandingLogo = vi
      .fn<BrandingLogoFetcher['fetchBrandingLogo']>()
      .mockImplementationOnce(() => oldRequest.promise)
      .mockImplementationOnce(() => newRequest.promise);
    const store = new BrandingLogoStore({ client: { fetchBrandingLogo } });

    const oldResult = store.ensure('/api/local/branding/logo?v=old');
    const newResult = store.ensure('/api/local/branding/logo?v=new');
    newRequest.resolve(imageResponse('image/png', 'TkVX'));
    await expect(newResult).resolves.toEqual({
      version: 'new',
      dataUrl: 'data:image/png;base64,TkVX',
    });

    oldRequest.resolve(imageResponse('image/png', 'T0xE'));
    await expect(oldResult).resolves.toBeNull();
    expect(store.get('/api/local/branding/logo?v=new')?.version).toBe('new');
    expect(store.get('/api/local/branding/logo?v=old')).toBeNull();
  });
});
