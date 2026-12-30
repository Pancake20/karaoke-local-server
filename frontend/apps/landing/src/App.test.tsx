// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

type FetchHandler = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function mockPlansFetch(handler: FetchHandler) {
  const fetchMock = vi.fn(handler);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  mockPlansFetch(() => new Promise<Response>(() => {}));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  return render(<App />);
}

describe('Void landing page', () => {
  it('renders a single h1 and the main content sections', () => {
    const { container } = renderPage();

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Satu sistem karaoke untuk banyak venue.',
    );
    expect(container.querySelector('#masalah')).not.toBeNull();
    expect(container.querySelector('#fitur')).not.toBeNull();
    expect(container.querySelector('#alur')).not.toBeNull();
    expect(container.querySelector('#venue')).not.toBeNull();
    expect(container.querySelector('#paket')).not.toBeNull();
    expect(container.querySelector('#faq')).not.toBeNull();
    expect(container.querySelector('#kontak')).not.toBeNull();
  });

  it('renders the Void wordmark images in header and footer', () => {
    const { container } = renderPage();
    const headerLink = screen.getByRole('link', { name: 'Void, kembali ke atas' });
    const headerWordmark = headerLink.querySelector('img.wordmark__image');
    expect(headerWordmark?.getAttribute('alt')).toBe('Void');
    expect(headerWordmark?.getAttribute('width')).toBe('96');
    expect(headerWordmark?.getAttribute('height')).toBe('30');

    const footerWordmark = container.querySelector('footer.site-footer img.wordmark--footer');
    expect(footerWordmark?.getAttribute('alt')).toBe('Void');
    expect(footerWordmark?.getAttribute('width')).toBe('109');
    expect(footerWordmark?.getAttribute('height')).toBe('34');
  });

  it('keeps heading levels in order without skipping a level', () => {
    const { container } = renderPage();
    const headings = Array.from(
      container.querySelectorAll<HTMLHeadingElement>('h1, h2, h3, h4, h5, h6'),
    );
    const levels = headings.map((heading) => Number(heading.tagName.slice(1)));

    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (let index = 1; index < levels.length; index += 1) {
      expect(levels[index] - levels[index - 1]).toBeLessThanOrEqual(1);
    }
  });

  it('points every in-page link at an element that exists', () => {
    const { container } = renderPage();
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));

    expect(links.length).toBeGreaterThan(10);
    for (const link of links) {
      const href = link.getAttribute('href');
      expect(href).not.toBe('#');
      expect(href).not.toBeNull();
      expect(container.querySelector(href as string)).not.toBeNull();
    }
  });

  it('renders the required component features and license numbers', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';

    for (const label of [
      'Central Cloud',
      'Local Server',
      'Kasir',
      'Tablet',
      'Room Client',
      'Branding',
      'Lisensi',
      'hari ke-5',
      'hari ke-7',
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain('60 menit');
  });

  it('shows a loading status for packages without inventing cards', () => {
    const { container } = renderPage();
    const status = screen.getByRole('progressbar', { name: 'Memuat paket langganan' });
    expect(status.textContent).toContain('Memuat paket langganan...');
    const section = container.querySelector<HTMLElement>('#paket');
    expect(within(section as HTMLElement).queryByRole('article')).toBeNull();
  });

  it('renders packages from the public API with Rupiah prices and Pesan links to #kontak', async () => {
    const fetchMock = mockPlansFetch(() =>
      Promise.resolve(
        jsonResponse([
          {
            id: 'plan-basic',
            name: 'Basic',
            max_rooms: 2,
            price_monthly: 500000,
            features: ['2 rooms'],
          },
          {
            id: 'plan-pro',
            name: 'Pro',
            max_rooms: 6,
            price_monthly: 1500000,
            features: ['6 rooms', 'priority support'],
          },
        ]),
      ),
    );
    const { container } = renderPage();
    const section = container.querySelector<HTMLElement>('#paket');
    expect(section).not.toBeNull();
    const scoped = within(section as HTMLElement);

    expect(
      (await scoped.findByRole('heading', { level: 3, name: 'Pro' })).textContent,
    ).toBe('Pro');
    expect(
      scoped
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(['Basic', 'Pro']);
    expect(scoped.getByText('Rp 500.000')).toBeTruthy();
    expect(scoped.getByText('Rp 1.500.000')).toBeTruthy();
    expect(scoped.getByText('Maksimal 2 ruangan')).toBeTruthy();
    expect(scoped.getByText('Maksimal 6 ruangan')).toBeTruthy();
    expect(scoped.getByText('priority support')).toBeTruthy();

    const featuresLists = scoped.getAllByRole('list');
    expect(featuresLists).toHaveLength(2);
    expect(featuresLists[0].getAttribute('role')).toBe('list');

    const pesanLinks = scoped.getAllByRole('link', { name: 'Pesan' });
    expect(pesanLinks).toHaveLength(2);
    for (const link of pesanLinks) {
      expect(link.getAttribute('href')).toBe('#kontak');
    }
    expect(container.querySelector('#kontak')).not.toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/cloud/plans/public');
    expect(init?.method).toBe('GET');
    expect(init?.headers).toEqual({ Accept: 'application/json' });

    for (const svg of section?.querySelectorAll('svg') ?? []) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
    }
  });

  it('shows an honest empty state with a contact link when the catalog is empty', async () => {
    mockPlansFetch(() => Promise.resolve(jsonResponse([])));
    const { container } = renderPage();
    const section = container.querySelector<HTMLElement>('#paket');
    const scoped = within(section as HTMLElement);

    expect(
      (await scoped.findByText('Belum ada paket langganan yang tersedia saat ini.')).textContent,
    ).toContain('Belum ada paket langganan');
    expect(scoped.queryByRole('article')).toBeNull();
    const contactLink = scoped.getByRole('link', { name: 'Hubungi kami' });
    expect(contactLink.getAttribute('href')).toBe('#kontak');
  });

  it('shows a short error state with a contact link when the catalog fails to load', async () => {
    mockPlansFetch(() => Promise.reject(new Error('network down')));
    const { container } = renderPage();
    const section = container.querySelector<HTMLElement>('#paket');
    const scoped = within(section as HTMLElement);

    expect((await scoped.findByText('Daftar paket belum dapat dimuat.')).textContent).toContain(
      'belum dapat dimuat',
    );
    expect(scoped.queryByRole('article')).toBeNull();
    const contactLink = scoped.getByRole('link', { name: 'Hubungi kami' });
    expect(contactLink.getAttribute('href')).toBe('#kontak');
  });

  it('opens and closes a FAQ item with the native disclosure control', () => {
    const { container } = renderPage();
    const items = Array.from(container.querySelectorAll('details'));

    expect(items).toHaveLength(6);
    const first = items[0];
    const summary = first.querySelector('summary');
    expect(summary).not.toBeNull();
    expect(first.open).toBe(false);

    fireEvent.click(summary as HTMLElement);
    expect(first.open).toBe(true);

    fireEvent.click(summary as HTMLElement);
    expect(first.open).toBe(false);
  });

  it('toggles the mobile menu, closes it from a link, and supports Escape', () => {
    const { container } = renderPage();
    const button = screen.getByRole('button', { name: /menu/i });
    const mobileNav = container.querySelector<HTMLElement>('#menu-mobile');

    expect(mobileNav).not.toBeNull();
    expect(mobileNav?.hidden).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(mobileNav?.hidden).toBe(false);

    const mobileLink = within(mobileNav as HTMLElement).getByRole('link', { name: 'Fitur' });
    fireEvent.click(mobileLink);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(mobileNav?.hidden).toBe(true);

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(mobileNav?.hidden).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('keeps copy and assets honest and free of forbidden content', () => {
    const { container } = renderPage();
    const text = (container.textContent ?? '').toLowerCase();

    expect(text).not.toContain('\u2014');
    for (const forbidden of [
      'testimoni',
      'pelanggan kami',
      'gratis',
      'self-service',
      'payment gateway',
      'whatsapp',
      'iframe',
      'apk',
      'statistik',
    ]) {
      expect(text).not.toMatch(new RegExp(`\\b${forbidden}\\b`, 'i'));
    }

    const images = Array.from(container.querySelectorAll('img'));
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image.getAttribute('alt')).toBe('Void');
      expect(image.getAttribute('src')).not.toMatch(/^https?:/);
    }
    expect(container.querySelectorAll('a[href^="http"]')).toHaveLength(0);
  });

  it('gives non-nav lists an explicit list role for Safari list-style removal', () => {
    const { container } = renderPage();
    const lists = Array.from(
      container.querySelectorAll<HTMLElement>('ul, ol'),
    ).filter((list) => !list.closest('nav') && !list.closest('[aria-hidden="true"]'));

    expect(lists.length).toBeGreaterThan(5);
    for (const list of lists) {
      expect(list.getAttribute('role')).toBe('list');
    }
  });

  it('marks every inline SVG as decorative', () => {
    const { container } = renderPage();
    const svgs = Array.from(container.querySelectorAll('svg'));

    expect(svgs.length).toBeGreaterThan(5);
    for (const svg of svgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('focusable')).toBe('false');
    }
  });

  it('places the demo segment between workflow and venue with a link to the full demo', () => {
    const { container } = renderPage();
    const demo = container.querySelector<HTMLElement>('#demo');
    expect(demo).not.toBeNull();
    expect(demo?.tagName).toBe('SECTION');

    const ids = Array.from(container.querySelectorAll<HTMLElement>('main > section')).map(
      (section) => section.id,
    );
    expect(ids.indexOf('demo')).toBeGreaterThan(ids.indexOf('alur'));
    expect(ids.indexOf('demo')).toBeLessThan(ids.indexOf('venue'));

    const scoped = within(demo as HTMLElement);
    const cta = scoped.getByRole('link', { name: 'Buka demo lengkap' });
    expect(cta.getAttribute('href')).toBe('/demo/');
  });

  it('switches the four demo tabs by click, arrow keys, Home/End, Enter, and Space', () => {
    const { container } = renderPage();
    const demo = container.querySelector<HTMLElement>('#demo');
    const scoped = within(demo as HTMLElement);

    const tablist = scoped.getByRole('tablist', { name: 'Tampilan demo produk' });
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Portal kasir',
      'Tablet ruangan',
      'Layar TV',
      'Panggilan waitress',
    ]);

    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[0].tabIndex).toBe(0);
    for (const tab of tabs.slice(1)) {
      expect(tab.getAttribute('aria-selected')).toBe('false');
      expect(tab.tabIndex).toBe(-1);
    }

    const panels = scoped.getAllByRole('tabpanel', { hidden: true });
    expect(panels).toHaveLength(4);
    for (const [index, tab] of tabs.entries()) {
      const panel = panels[index];
      expect(tab.getAttribute('aria-controls')).toBe(panel.id);
      expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
      expect(panel.hidden).toBe(index !== 0);
    }
    expect(scoped.getByRole('tabpanel', { name: 'Portal kasir' }).textContent).toContain(
      'Pendapatan hari ini',
    );
    expect(panels[1].textContent).toContain('Cari lagu, penyanyi, atau kata kunci');
    expect(panels[2].textContent).toContain('Sisa waktu');
    expect(panels[3].textContent).toContain('Panggilan Waitress');

    fireEvent.click(tabs[1]);
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].tabIndex).toBe(0);
    expect(tabs[0].getAttribute('aria-selected')).toBe('false');
    expect(tabs[0].tabIndex).toBe(-1);
    expect(panels[1].hidden).toBe(false);
    expect(panels[0].hidden).toBe(true);

    tabs[1].focus();
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[2]);

    fireEvent.keyDown(tabs[2], { key: 'End' });
    expect(tabs[3].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3], { key: 'ArrowLeft' });
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[2]);

    fireEvent.keyDown(tabs[2], { key: 'Home' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabs[0]);

    fireEvent.keyDown(tabs[0], { key: ' ' });
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(tabs[1], { key: 'Enter' });
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(panels[1].hidden).toBe(false);
  });

  it('adds a Demo link to the desktop nav, mobile menu, and footer', () => {
    const { container } = renderPage();
    const desktopNav = screen.getByRole('navigation', { name: 'Menu utama' });
    expect(within(desktopNav).getByRole('link', { name: 'Demo' }).getAttribute('href')).toBe(
      '/demo/',
    );

    const mobileNav = container.querySelector<HTMLElement>('#menu-mobile');
    expect(mobileNav?.querySelector('a[href="/demo/"]')?.textContent).toBe('Demo');

    const footerNav = screen.getByRole('navigation', { name: 'Menu footer' });
    expect(within(footerNav).getByRole('link', { name: 'Demo' }).getAttribute('href')).toBe(
      '/demo/',
    );
  });

  it('describes tablet song search without URL paste claims', () => {
    const { container } = renderPage();
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/tempel|menempel/i);

    const features = container.querySelector<HTMLElement>('#fitur');
    expect(features?.textContent).toContain('judul, nama penyanyi, atau kata kunci');
    const workflow = container.querySelector<HTMLElement>('#alur');
    expect(workflow?.textContent).toContain('judul, penyanyi, atau kata kunci');
  });
});
