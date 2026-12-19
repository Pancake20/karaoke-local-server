// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RoomScreen, type RoomScreenProps } from '../renderer/src/screens/RoomScreen';
import type { AppStatus, RoomSnapshot } from '../shared/ipc';
import { makeRoomState } from './helpers';

const css = readFileSync(resolve(process.cwd(), 'renderer/src/styles.css'), 'utf8');

const status: AppStatus = {
  devicePaired: true,
  device: {
    serverUrl: 'http://localhost:8080',
    roomId: 'room-1',
    roomName: 'Ruang 1',
    siteName: 'Karaoke Harmoni',
    pairedAt: '2026-12-17T08:00:00.000Z',
  },
  connection: 'online',
  realtime: 'connected',
  error: null,
  pairingNotice: null,
  appVersion: '0.1.0',
  isPackaged: false,
};

function activeSnapshot(overrides: Parameters<typeof makeRoomState>[0] = {}): RoomSnapshot {
  return {
    state: makeRoomState({
      remaining_seconds: 1500,
      ...overrides,
    }),
    receivedAt: Date.now(),
    source: 'poll',
  };
}

function renderRoom(overrides: Partial<RoomScreenProps> = {}) {
  const props: RoomScreenProps = {
    status,
    snapshot: activeSnapshot(),
    warning: null,
    playerError: null,
    ...overrides,
  };
  return render(<RoomScreen {...props} />);
}

afterEach(cleanup);

describe('RoomScreen — overlay ringkas', () => {
  it('menampilkan timer pill notch yang selalu terlihat meski pemutaran idle dan antrean kosong', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T10:00:00.000Z'));
    try {
      renderRoom();

      const timer = screen.getByRole('timer');
      expect(timer.classList.contains('timer-notch')).toBe(true);
      expect(timer.textContent).toContain('Sisa waktu');
      expect(timer.textContent).toContain('25:00');
      expect(css).toMatch(/\.timer-notch\s*\{[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*left:\s*50%;/s);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tidak menampilkan timer saat sesi belum aktif', () => {
    renderRoom({
      snapshot: activeSnapshot({ session: null }),
    });

    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('tidak lagi merender scrim vignette dan CSS tidak memuat .room-scrim', () => {
    const { container } = renderRoom();

    expect(container.querySelector('.room-scrim')).toBeNull();
    expect(css).not.toContain('.room-scrim');
    expect(css).not.toMatch(/linear-gradient\(to (top|bottom),\s*rgba\(4,\s*6,\s*14/);
  });

  it('memberi garis tepi tipis pada teks overlay', () => {
    const { container } = renderRoom();
    const title = container.querySelector('.now-title');

    expect(title).not.toBeNull();
    expect(css).toMatch(/--overlay-text-stroke:\s*0\.6px/);
    expect(css).toMatch(/-webkit-text-stroke:\s*var\(--overlay-text-stroke\)/);
    expect(css).toMatch(/paint-order:\s*stroke fill/);
  });

  it('membuat elemen overlay lain lebih ringkas', () => {
    expect(css).toMatch(/\.queue-panel\s*\{[^}]*width:\s*min\(28vw,\s*380px\);/s);
    expect(css).toMatch(/\.now-title\s*\{[^}]*font-size:\s*clamp\(1\.25rem,\s*2\.1vw,\s*2rem\);/s);
    expect(css).toMatch(/\.connection-pill\s*\{[^}]*padding:\s*6px 12px;/s);
    expect(css).toMatch(/\.room-topbar\s*\{[^}]*padding:\s*2\.2vh 2vw;/s);
    expect(css).toMatch(/\.toast\s*\{[^}]*padding:\s*10px 16px;[^}]*font-size:\s*clamp\(0\.88rem,\s*1\.05vw,\s*1\.05rem\);/s);
  });
});


describe('RoomScreen — logo branding & nama site', () => {
  const logo = {
    version: 'abc123def456',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  };

  function waitingSnapshot(
    overrides: Parameters<typeof makeRoomState>[0] = {},
    branding?: { site_name?: string; logo_url?: string | null },
  ): RoomSnapshot {
    return {
      state: makeRoomState({
        session: null,
        ...(branding ? { branding } : {}),
        ...overrides,
      }),
      receivedAt: Date.now(),
      source: 'poll',
    };
  }

  it('layar idle tanpa logo memakai brand-dot dan pill menunggu di top-center tanpa kartu besar', () => {
    const { container } = renderRoom({
      snapshot: waitingSnapshot({}, { site_name: 'Karaoke Harmoni' }),
    });

    expect(container.querySelector('.room-identity .brand-dot')).not.toBeNull();
    expect(container.querySelector('.brand-logo')).toBeNull();
    expect(container.querySelector('.waiting-stage')).toBeNull();
    expect(container.querySelector('.waiting-logo')).toBeNull();
    expect(container.querySelector('.waiting-card')).toBeNull();
    expect(container.querySelector('.room-bottom')).toBeNull();

    const notch = container.querySelector('.waiting-notch');
    expect(notch).not.toBeNull();
    expect(notch?.textContent).toContain('Menunggu sesi aktif');
    expect(notch?.textContent).toContain('Ruang 1');

    expect(container.querySelector('.room-screen.is-waiting')).not.toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('layar idle dengan logo menampilkan logo full-screen dan logo kecil di topbar', () => {
    const { container } = renderRoom({
      snapshot: {
        ...waitingSnapshot({}, { site_name: 'Karaoke Harmoni' }),
        brandingLogo: logo,
      },
    });

    const big = container.querySelector('.waiting-stage img.waiting-logo');
    expect(big).not.toBeNull();
    expect(big?.getAttribute('src')).toBe(logo.dataUrl);
    expect(big?.getAttribute('alt')).toBe('Logo Karaoke Harmoni');

    const small = container.querySelector('.room-identity img.brand-logo');
    expect(small).not.toBeNull();
    expect(small?.getAttribute('src')).toBe(logo.dataUrl);
    expect(small?.getAttribute('alt')).toBe('');

    expect(container.querySelector('.brand-dot')).toBeNull();
    expect(container.querySelector('.waiting-card')).toBeNull();
    expect(container.querySelector('.room-bottom')).toBeNull();
    expect(screen.getByText('Menunggu sesi aktif')).toBeTruthy();
    expect(container.querySelector('.waiting-notch')?.textContent).toContain('Ruang 1');
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('sesi aktif dengan logo menampilkan logo kecil di topbar tanpa pill menunggu', () => {
    const { container } = renderRoom({
      snapshot: {
        ...activeSnapshot({ branding: { site_name: 'Karaoke Harmoni' } }),
        brandingLogo: logo,
      },
    });

    const small = container.querySelector('.room-identity img.brand-logo');
    expect(small).not.toBeNull();
    expect(small?.getAttribute('src')).toBe(logo.dataUrl);
    expect(small?.getAttribute('alt')).toBe('');
    expect(container.querySelector('.brand-dot')).toBeNull();
    expect(container.querySelector('.waiting-stage')).toBeNull();
    expect(container.querySelector('.waiting-logo')).toBeNull();
    expect(container.querySelector('.waiting-notch')).toBeNull();
    expect(screen.queryByText('Menunggu sesi aktif')).toBeNull();
    expect(container.querySelector('.room-screen.is-active')).not.toBeNull();
    expect(screen.getByRole('timer')).toBeTruthy();
  });

  it('pill menunggu dan timer notch tidak pernah tampil bersamaan', () => {
    const idle = renderRoom({ snapshot: waitingSnapshot() });
    expect(idle.container.querySelector('.waiting-notch')).not.toBeNull();
    expect(idle.container.querySelector('.timer-notch')).toBeNull();
    cleanup();

    const active = renderRoom({ snapshot: activeSnapshot() });
    expect(active.container.querySelector('.waiting-notch')).toBeNull();
    expect(active.container.querySelector('.timer-notch')).not.toBeNull();
  });

  it('site_name custom dari Branding mengalahkan device.siteName dan mengikuti snapshot baru', () => {
    const first: RoomSnapshot = {
      ...activeSnapshot({ branding: { site_name: 'Karaoke Harmoni' } }),
      brandingLogo: logo,
    };
    const second: RoomSnapshot = {
      ...activeSnapshot({ branding: { site_name: 'Karaoke Nusantara' } }),
      brandingLogo: logo,
    };
    const { container, rerender } = render(
      <RoomScreen status={status} snapshot={first} warning={null} playerError={null} />,
    );

    expect(status.device?.siteName).toBe('Karaoke Harmoni');
    expect(container.querySelector('.site-name')?.textContent).toBe('Karaoke Harmoni');

    rerender(<RoomScreen status={status} snapshot={second} warning={null} playerError={null} />);
    expect(container.querySelector('.site-name')?.textContent).toBe('Karaoke Nusantara');
  });

  it('site_name kosong di branding jatuh ke device.siteName lalu "Karaoke"', () => {
    const withEmpty = renderRoom({
      snapshot: activeSnapshot({ branding: { site_name: '  ' } }),
    });
    expect(withEmpty.container.querySelector('.site-name')?.textContent).toBe('Karaoke Harmoni');
    cleanup();

    const withoutDeviceName = renderRoom({
      status: { ...status, device: status.device ? { ...status.device, siteName: '' } : null },
      snapshot: activeSnapshot({ branding: { site_name: '' } }),
    });
    expect(withoutDeviceName.container.querySelector('.site-name')?.textContent).toBe('Karaoke');
  });

  it('CSS logo idle full-screen, pill menunggu ala notch, dan tanpa kartu besar', () => {
    expect(css).toMatch(/\.brand-logo\s*\{[^}]*object-fit:\s*contain;/s);
    expect(css).toMatch(
      /\.room-identity\s+\.brand-logo\s*\{[^}]*width:\s*auto;[^}]*height:\s*22px;[^}]*max-width:\s*88px;[^}]*border-radius:\s*6px;/s,
    );

    expect(css).toMatch(/\.waiting-stage\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;/s);
    expect(css).toMatch(
      /\.waiting-stage\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*center;/s,
    );
    expect(css).toMatch(/\.waiting-stage\s*\{[^}]*padding:\s*12vh 6vw 6vh;/s);
    expect(css).toMatch(
      /\.waiting-logo\s*\{[^}]*display:\s*block;[^}]*width:\s*100%;[^}]*height:\s*100%;/s,
    );
    expect(css).toMatch(/\.waiting-logo\s*\{[^}]*object-fit:\s*contain;/s);
    expect(css).not.toMatch(/\.waiting-card\s*\{/);
    expect(css).not.toContain('.waiting-eyebrow');

    expect(css).toMatch(
      /\.waiting-notch\s*\{[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*left:\s*50%;[^}]*transform:\s*translateX\(-50%\);/s,
    );
    expect(css).toMatch(/\.waiting-notch\s*\{[^}]*z-index:\s*3;/s);
    expect(css).toMatch(/\.waiting-notch\s*\{[^}]*border:\s*1px solid var\(--border\);/s);
    expect(css).toMatch(/\.waiting-notch\s*\{[^}]*background:\s*rgba\(7,\s*10,\s*20,\s*0\.95\);/s);
    expect(css).toMatch(
      /\.waiting-notch-label\s*\{[^}]*font-size:\s*clamp\(0\.85rem,\s*1vw,\s*1rem\);/s,
    );
    expect(css).toMatch(/\.waiting-notch-label\s*\{[^}]*font-weight:\s*700;/s);
  });
});
