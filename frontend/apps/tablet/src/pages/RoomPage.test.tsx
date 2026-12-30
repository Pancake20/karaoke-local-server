// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@karaoke/api-client';
import type { RealtimeClient, RealtimeOptions } from '@karaoke/api-client';
import type {
  KaraokeSession,
  LicenseInfo,
  QueueItem,
  RoomCatalogItem,
  RoomCatalogResponse,
  RoomState,
  WaitressCall,
  YouTubeSearchResult,
} from '@karaoke/shared';
import { ToastProvider, swal } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { RoomPage } from './RoomPage';

vi.mock('../api', () => ({
  api: {
    getToken: vi.fn(() => null),
    getRoomState: vi.fn(),
    getRoomCatalog: vi.fn(),
    sendPlaybackCommand: vi.fn(),
    enqueueSong: vi.fn(),
    removeQueueItem: vi.fn(),
    searchYouTube: vi.fn(),
    callWaitress: vi.fn(),
  },
  env: {
    localApiUrl: 'http://localhost:8080',
    localWsUrl: 'ws://localhost:8083',
    reverbAppKey: 'key',
  },
}));

const realtimeMock = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock('@karaoke/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@karaoke/api-client')>();
  return {
    ...actual,
    createRealtime: realtimeMock.create,
  };
});

function makeLicense(nowMs: number): LicenseInfo {
  return {
    site_code: 'karaoke-harmoni',
    site_name: 'Karaoke Harmoni',
    status: 'active',
    max_rooms: 6,
    issued_at: new Date(nowMs).toISOString(),
    expires_at: new Date(nowMs + 86_400_000).toISOString(),
    offline_grace_days: 7,
    offline_days_count: 0,
    last_verified_online_at: new Date(nowMs).toISOString(),
    can_start_session: true,
    can_extend_session: true,
  };
}

function makeSession(nowMs: number, overrides: Partial<KaraokeSession> = {}): KaraokeSession {
  return {
    id: 's1',
    room_id: 'room-2',
    room_name: 'Ruang 2',
    cashier_id: 'cashier-1',
    cashier_name: 'Kasir',
    started_at: new Date(nowMs - 60_000).toISOString(),
    scheduled_end_at: new Date(nowMs + 3_540_000).toISOString(),
    actual_end_at: null,
    status: 'active',
    duration_minutes: 60,
    rate_per_hour: 150000,
    total_amount: 150000,
    is_prepaid: true,
    ...overrides,
  };
}

function makeQueueItem(nowMs: number, overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    id: 'q1',
    session_id: 's1',
    youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    youtube_video_id: 'dQw4w9WgXcQ',
    title: 'Lagu A',
    thumbnail_url: '',
    position: 1,
    status: 'queued',
    added_at: new Date(nowMs).toISOString(),
    added_by: 'kasir',
    ...overrides,
  };
}

function makeRoomState(nowMs: number, positionSeconds: number): RoomState {
  return {
    room: { id: 'room-2', name: 'Ruang 2', room_type_name: 'VIP', hourly_rate: 150000 },
    session: null,
    remaining_seconds: 0,
    queue: [],
    playback: {
      status: 'playing',
      current_item: {
        id: 'q1',
        session_id: 's1',
        youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        youtube_video_id: 'dQw4w9WgXcQ',
        title: 'Lagu A',
        thumbnail_url: '',
        position: 1,
        status: 'playing',
        added_at: new Date(nowMs).toISOString(),
        added_by: 'kasir',
      },
      position_seconds: positionSeconds,
      volume: 70,
      updated_at: new Date(nowMs - 20_000).toISOString(),
    },
    tablet_locked: false,
    license: makeLicense(nowMs),
    server_time: new Date(nowMs - 15_000).toISOString(),
  };
}

function makeCatalogItem(overrides: Partial<RoomCatalogItem> = {}): RoomCatalogItem {
  return {
    video_id: 'abc12345678',
    title: 'Lagu Katalog',
    channel_title: 'Channel A',
    thumbnail_url: '',
    duration_seconds: 200,
    room_name: 'Ruang 1',
    last_played_at: new Date().toISOString(),
    play_count: 3,
    codec: 'opus',
    ...overrides,
  };
}

function makeCatalogResponse(items: RoomCatalogItem[]): RoomCatalogResponse {
  return {
    items,
    meta: { page: 1, per_page: 24, total: items.length, has_more: false },
  };
}

function makeYouTubeResult(overrides: Partial<YouTubeSearchResult> = {}): YouTubeSearchResult {
  return {
    video_id: 'yt000000001',
    title: 'Hasil YouTube',
    channel_title: 'Channel YT',
    thumbnail_url: '',
    youtube_url: 'https://www.youtube.com/watch?v=yt000000001',
    ...overrides,
  };
}

function makeActiveRoomState(nowMs: number, overrides: Partial<RoomState> = {}): RoomState {
  return {
    ...makeRoomState(nowMs, 0),
    session: makeSession(nowMs),
    remaining_seconds: 3540,
    server_time: new Date(nowMs).toISOString(),
    ...overrides,
  };
}

function makeWaitressCall(overrides: Partial<WaitressCall> = {}): WaitressCall {
  return {
    id: 'wc1',
    room_id: 'room-2',
    room_name: 'Ruang 2',
    session_id: 's1',
    device_id: 'device-1',
    status: 'pending',
    requested_at: new Date().toISOString(),
    resolved_at: null,
    resolved_by_user_id: null,
    resolved_by_name: null,
    resolution: null,
    ...overrides,
  };
}

const deviceSession = {
  token: 'device-token',
  deviceType: 'tablet' as const,
  roomId: 'room-2',
  roomName: 'Ruang 2',
  siteName: 'Karaoke Harmoni',
};

function renderPage(
  overrides: { onUnpair?: () => void; onReauthRequired?: (message: string) => void } = {},
) {
  return render(
    <ToastProvider>
      <RoomPage
        deviceSession={deviceSession}
        onUnpair={overrides.onUnpair ?? vi.fn()}
        onReauthRequired={overrides.onReauthRequired ?? vi.fn()}
      />
    </ToastProvider>,
  );
}

async function waitForSearchEnabled(): Promise<HTMLInputElement> {
  const input = screen.getByLabelText('Cari lagu') as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  return input;
}

function searchStrip(): HTMLElement {
  return document.querySelector('.kk-tablet-search-strip') as HTMLElement;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(api.getToken).mockReturnValue(null);
  vi.mocked(api.getRoomCatalog).mockResolvedValue(makeCatalogResponse([]));
  vi.mocked(api.enqueueSong).mockResolvedValue(makeQueueItem(Date.now()));
  vi.mocked(api.sendPlaybackCommand).mockResolvedValue({
    ...makeRoomState(Date.now(), 0).playback,
  });
  vi.mocked(api.removeQueueItem).mockResolvedValue(undefined);
  vi.mocked(api.searchYouTube).mockResolvedValue([]);
  vi.mocked(api.callWaitress).mockResolvedValue({
    ...makeWaitressCall(),
    already_pending: false,
  });
  realtimeMock.create.mockImplementation((options: RealtimeOptions): RealtimeClient => ({
    start: () => options.onStatus?.('connected'),
    stop: vi.fn(),
    getStatus: () => 'connected',
  }));
});

afterEach(() => {
  swal.close();
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('tablet RoomPage', () => {
  it('renders the live playback position instead of the stale snapshot position', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 10));

    renderPage();

    await waitFor(() => expect(api.getRoomState).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Posisi 00:(30|31)$/)).toBeTruthy());
    expect(screen.queryByText('Posisi 00:10')).toBeNull();
  });

  it('menampilkan Menyiapkan lagu… dan membekukan posisi sebelum audio dikonfirmasi', async () => {
    const now = Date.now();
    const state = makeRoomState(now, 10);
    state.playback = { ...state.playback, confirmed_at: null };
    vi.mocked(api.getRoomState).mockResolvedValue(state);

    renderPage();

    await waitFor(() => expect(screen.getByText('Menyiapkan lagu…')).toBeTruthy());
    expect(screen.getByText('Posisi 00:10')).toBeTruthy();
    expect(screen.queryByText('Diputar')).toBeNull();
    expect(screen.getByRole('button', { name: 'Jeda' })).toBeTruthy();
  });

  it('shows Putar and plays immediately from the catalog when playback is idle', async () => {
    const now = Date.now();
    const item = makeCatalogItem();
    vi.mocked(api.getRoomState).mockResolvedValue({
      ...makeRoomState(now, 0),
      session: makeSession(now),
      remaining_seconds: 3540,
      playback: {
        ...makeRoomState(now, 0).playback,
        status: 'idle',
        current_item: null,
        confirmed_at: null,
      },
    });
    vi.mocked(api.getRoomCatalog).mockResolvedValue(makeCatalogResponse([item]));

    renderPage();

    const list = await screen.findByRole('list', { name: 'Daftar katalog lagu' });
    const action = within(list).getByRole('button', { name: 'Putar' });
    expect(screen.getByText('Lagu Katalog')).toBeTruthy();
    expect(screen.getByText('Channel A')).toBeTruthy();
    expect(screen.getByText('03:20')).toBeTruthy();
    expect(list.querySelector('img.kk-catalog-cover')).toBeTruthy();
    expect(action.className).toContain('kk-touch-btn');
    expect(screen.queryByText('Terakhir di Ruang 1')).toBeNull();
    expect(screen.queryByText('Belum ada riwayat ruangan')).toBeNull();
    expect(within(list).queryByText(/diputar/)).toBeNull();
    expect(within(list).queryByText('Tersimpan')).toBeNull();

    fireEvent.click(action);

    await waitFor(() =>
      expect(api.enqueueSong).toHaveBeenCalledWith({
        youtube_url: 'https://www.youtube.com/watch?v=abc12345678',
        title: 'Lagu Katalog',
        channel_title: 'Channel A',
      }),
    );
    await waitFor(() =>
      expect(api.sendPlaybackCommand).toHaveBeenCalledWith({
        action: 'play',
        video_id: 'abc12345678',
      }),
    );
  });

  it('shows Antre and only enqueues from the catalog while playing', async () => {
    const now = Date.now();
    const item = makeCatalogItem();
    vi.mocked(api.getRoomState).mockResolvedValue({
      ...makeRoomState(now, 15),
      session: makeSession(now),
      remaining_seconds: 3540,
      playback: {
        ...makeRoomState(now, 15).playback,
        confirmed_at: new Date(now - 5_000).toISOString(),
      },
    });
    vi.mocked(api.getRoomCatalog).mockResolvedValue(makeCatalogResponse([item]));

    renderPage();

    const list = await screen.findByRole('list', { name: 'Daftar katalog lagu' });
    const action = within(list).getByRole('button', { name: 'Antre' });
    fireEvent.click(action);

    await waitFor(() =>
      expect(api.enqueueSong).toHaveBeenCalledWith({
        youtube_url: 'https://www.youtube.com/watch?v=abc12345678',
        title: 'Lagu Katalog',
        channel_title: 'Channel A',
      }),
    );
    expect(api.sendPlaybackCommand).not.toHaveBeenCalled();
  });

  it('shows only the countdown and status badge in the top bar timer notch', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();

    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    const countdown = await within(topbar).findByTestId('room-countdown');
    await waitFor(() => expect(countdown.textContent).toMatch(/^(59:00|58:59)$/));

    const notch = topbar.querySelector('.kk-notch') as HTMLElement;
    expect(within(notch).getByText('Berjalan')).toBeTruthy();
    expect(within(notch).queryByRole('button')).toBeNull();
    expect(within(notch).queryByText(/[▲▼×]/)).toBeNull();
    expect(within(notch).queryByTestId('timer-notch-details')).toBeNull();
    expect(topbar.querySelector('.kk-notch-details')).toBeNull();
    expect(topbar.querySelector('.kk-notch-button')).toBeNull();
    expect(screen.queryByText('Paket 60 menit')).toBeNull();
  });

  it('opens and closes the queue overlay panel from the right-side handle only', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue({
      ...makeRoomState(now, 0),
      session: makeSession(now),
      remaining_seconds: 3540,
      queue: [makeQueueItem(now, { title: 'Lagu Antrean' })],
    });

    renderPage();

    await waitFor(() => expect(api.getRoomState).toHaveBeenCalled());
    const panel = screen.getByLabelText('Antrean Lagu');
    expect(panel.getAttribute('aria-hidden')).toBe('true');

    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    expect(within(topbar).queryByRole('button', { name: /Antrean/ })).toBeNull();
    expect(document.querySelector('.kk-queue-toggle')).toBeNull();

    const handle = screen.getByRole('button', { name: 'Buka antrean (1 lagu)' });
    expect(handle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(handle);
    expect(handle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.getAttribute('aria-hidden')).toBe('false');
    expect(screen.getByText('Lagu Antrean')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Tutup antrean' }));
    expect(handle.getAttribute('aria-expanded')).toBe('false');
    expect(panel.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows Terputus as a dot-only button without visible text and refreshes state on tap', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 0));

    renderPage();

    const status = await screen.findByRole('button', { name: 'Terputus' });
    expect(status.textContent).toBe('');
    expect(status.className).toContain('kk-connection-off');
    expect(status.querySelector('.kk-connection-dot')?.getAttribute('aria-hidden')).toBe('true');
    expect(status.getAttribute('data-status')).toBe('stopped');
    expect(status.getAttribute('title')).toBe('Koneksi terputus. Ketuk untuk mencoba lagi.');

    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    const live = within(topbar).getByRole('status');
    expect(live.textContent).toBe('Terputus');
    expect(live.getAttribute('aria-live')).toBe('assertive');

    fireEvent.click(status);
    await waitFor(() => expect(api.getRoomState).toHaveBeenCalledTimes(2));
  });

  it('shows Terhubung as a dot-only button when realtime connects and restarts realtime on tap', async () => {
    const now = Date.now();
    vi.mocked(api.getToken).mockReturnValue('device-token');
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 0));

    renderPage();

    const status = await screen.findByRole('button', { name: 'Terhubung' });
    expect(status.textContent).toBe('');
    expect(status.className).toContain('kk-connection-on');
    expect(status.getAttribute('data-status')).toBe('connected');
    expect(status.getAttribute('title')).toBe(
      'Koneksi realtime aktif. Ketuk untuk menyegarkan.',
    );
    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    expect(within(topbar).getByRole('status').textContent).toBe('Terhubung');
    expect(realtimeMock.create).toHaveBeenCalledTimes(1);

    fireEvent.click(status);
    await waitFor(() => expect(realtimeMock.create).toHaveBeenCalledTimes(2));
  });

  it('opens the unpair confirmation after a long press and unpairs on confirm', async () => {
    const now = Date.now();
    const onUnpair = vi.fn();
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 0));

    renderPage({ onUnpair });
    await waitFor(() => expect(api.getRoomState).toHaveBeenCalled());

    const identity = screen.getByRole('button', {
      name: /Ruang 2\. Tahan lama untuk melepas tablet\./,
    });

    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(identity);
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(screen.getByText('Lepas tablet dari ruangan?')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Lepas Tablet' }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(onUnpair).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the unpair confirmation from the keyboard on the room identity', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 0));

    renderPage();
    await waitFor(() => expect(api.getRoomState).toHaveBeenCalled());

    const identity = screen.getByRole('button', {
      name: /Ruang 2\. Tahan lama untuk melepas tablet\./,
    });
    fireEvent.keyDown(identity, { key: 'Enter' });

    expect(screen.getByText('Lepas tablet dari ruangan?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Lepas Tablet' })).toBeTruthy();
  });

  it('disables playback, queue, and search controls when the active session ends', async () => {
    const now = Date.now();
    const activeState: RoomState = {
      ...makeRoomState(now, 0),
      session: makeSession(now),
      remaining_seconds: 3540,
      server_time: new Date(now).toISOString(),
    };
    const endedState: RoomState = {
      ...makeRoomState(now, 0),
      session: null,
      remaining_seconds: 0,
      server_time: new Date(now).toISOString(),
    };

    vi.mocked(api.getRoomState)
      .mockResolvedValueOnce(activeState)
      .mockResolvedValue(endedState);

    renderPage();

    const searchInput = (await screen.findByLabelText('Cari lagu')) as HTMLInputElement;
    const searchButton = (await screen.findByRole('button', { name: 'Cari' })) as HTMLButtonElement;
    const pauseButton = (await screen.findByRole('button', { name: 'Jeda' })) as HTMLButtonElement;
    const skipButton = screen.getByRole('button', { name: 'Lewati' }) as HTMLButtonElement;

    expect(searchInput.disabled).toBe(false);
    expect(searchButton.disabled).toBe(false);
    expect(pauseButton.disabled).toBe(false);
    expect(skipButton.disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Terputus' }));

    await waitFor(() => expect(screen.getByText('Menunggu sesi dimulai')).toBeTruthy());
    expect(searchInput.disabled).toBe(true);
    expect(searchButton.disabled).toBe(true);
    expect(pauseButton.disabled).toBe(true);
    expect(skipButton.disabled).toBe(true);
    expect(api.searchYouTube).not.toHaveBeenCalled();
  });

  it('renders no tab navigation or sidebar session summary and puts the single search field in its own strip below the top bar', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();

    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    const strip = searchStrip();
    await screen.findByTestId('room-countdown');

    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sesi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Katalog' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Temukan Lagu' })).toBeNull();
    expect(screen.queryByText('Sesi aktif')).toBeNull();
    expect(screen.queryByText(/lagu di antrean/)).toBeNull();
    expect(document.querySelector('.kk-tablet-session-brief')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Katalog' })).toBeTruthy();

    expect(within(topbar).queryByRole('search')).toBeNull();
    expect(
      topbar.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const searchForm = within(strip).getByRole('search');
    const input = within(searchForm).getByLabelText('Cari lagu') as HTMLInputElement;
    expect(input.type).toBe('search');
    expect(input.placeholder).toBe('Cari lagu, penyanyi, atau kata kunci');
    expect(input.disabled).toBe(false);
    expect(within(searchForm).getByRole('button', { name: 'Cari' })).toBeTruthy();
    expect(within(topbar).getByTestId('room-countdown')).toBeTruthy();
    expect(screen.getAllByRole('search')).toHaveLength(1);
  });

  it('debounces catalog search from the search strip and never calls YouTube per keystroke', async () => {
    const now = Date.now();
    const item = makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'balon' ? [item] : []),
    );

    renderPage();

    const input = await waitForSearchEnabled();
    await waitFor(() => expect(api.getRoomCatalog).toHaveBeenCalledTimes(1));

    fireEvent.change(input, { target: { value: 'balon' } });
    expect(api.getRoomCatalog).toHaveBeenCalledTimes(1);

    await waitFor(() =>
      expect(api.getRoomCatalog).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'balon', page: 1, per_page: 24, sort: 'recent' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    expect(await screen.findByText('Balon Udara')).toBeTruthy();
    expect(api.searchYouTube).not.toHaveBeenCalled();
  });

  it('calls YouTube on explicit submit while keeping catalog results visible', async () => {
    const now = Date.now();
    const item = makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q ? [item] : []),
    );
    vi.mocked(api.searchYouTube).mockResolvedValue([
      makeYouTubeResult({ title: 'Balon YouTube' }),
    ]);

    renderPage();
    await waitForSearchEnabled();

    const strip = searchStrip();
    const input = within(strip).getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(within(strip).getByRole('button', { name: 'Cari' }));

    await waitFor(() =>
      expect(api.searchYouTube).toHaveBeenCalledWith(
        'balon',
        8,
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    const youtubeSection = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    expect(await within(youtubeSection).findByText('Balon YouTube')).toBeTruthy();
    expect(within(youtubeSection).getByRole('button', { name: 'Tambah' })).toBeTruthy();
    expect(await screen.findByText('Balon Udara')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'balon kedua' } });
    fireEvent.submit(within(strip).getByRole('search'));

    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(2));
    expect(api.searchYouTube).toHaveBeenLastCalledWith(
      'balon kedua',
      8,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('searches YouTube automatically when the catalog is empty and a session is active', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    await waitForSearchEnabled();

    fireEvent.change(screen.getByLabelText('Cari lagu'), { target: { value: 'tidak ada' } });

    await waitFor(
      () =>
        expect(api.searchYouTube).toHaveBeenCalledWith(
          'tidak ada',
          8,
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        ),
      { timeout: 2000 },
    );
    const youtubeSection = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    expect(
      await within(youtubeSection).findByText('Tidak ada hasil untuk kata kunci tersebut.'),
    ).toBeTruthy();
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);
  });

  it('does not call YouTube without an active session or while controls are locked', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(
      makeActiveRoomState(now, { tablet_locked: true }),
    );

    const first = renderPage();
    await screen.findByText('Tablet dikunci oleh kasir. Kontrol lagu dan antrean dinonaktifkan sementara.');
    const lockedInput = screen.getByLabelText('Cari lagu') as HTMLInputElement;
    expect(lockedInput.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Cari' }).hasAttribute('disabled')).toBe(true);
    first.unmount();

    vi.mocked(api.getRoomState).mockResolvedValue({
      ...makeRoomState(now, 0),
      session: null,
      remaining_seconds: 0,
      server_time: new Date(now).toISOString(),
    });
    renderPage();
    await screen.findByText('Menunggu sesi dimulai');
    const noSessionInput = screen.getByLabelText('Cari lagu') as HTMLInputElement;
    expect(noSessionInput.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Cari' }).hasAttribute('disabled')).toBe(true);
    expect(api.searchYouTube).not.toHaveBeenCalled();
  });

  it('deduplicates YouTube results by video_id and keeps catalog actions for cached songs', async () => {
    const now = Date.now();
    const cached = makeCatalogItem({ video_id: 'abc12345678', title: 'Lagu Katalog' });
    const duplicate = makeYouTubeResult({
      video_id: 'abc12345678',
      title: 'Lagu Katalog',
      youtube_url: 'https://www.youtube.com/watch?v=abc12345678',
    });
    const fresh = makeYouTubeResult({
      video_id: 'yt000000002',
      title: 'Lagu YouTube Baru',
      youtube_url: 'https://www.youtube.com/watch?v=yt000000002',
    });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'balon' ? [cached] : []),
    );
    vi.mocked(api.searchYouTube).mockResolvedValue([duplicate, fresh]);

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    const youtubeSection = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    await within(youtubeSection).findByText('Lagu YouTube Baru');
    expect(within(youtubeSection).queryByText('Lagu Katalog')).toBeNull();
    expect(screen.getAllByText('Lagu Katalog')).toHaveLength(1);
    expect(within(youtubeSection).getAllByRole('button', { name: 'Tambah' })).toHaveLength(1);

    const catalogList = await screen.findByRole('list', { name: 'Daftar katalog lagu' });
    const cachedCard = within(catalogList).getAllByRole('listitem')[0];
    expect(within(cachedCard).queryByText('Tersimpan')).toBeNull();

    fireEvent.click(within(cachedCard).getByRole('button', { name: 'Antre' }));
    await waitFor(() =>
      expect(api.enqueueSong).toHaveBeenCalledWith({
        youtube_url: 'https://www.youtube.com/watch?v=abc12345678',
        title: 'Lagu Katalog',
        channel_title: 'Channel A',
      }),
    );

    fireEvent.click(within(youtubeSection).getByRole('button', { name: 'Tambah' }));
    await waitFor(() =>
      expect(api.enqueueSong).toHaveBeenCalledWith({
        youtube_url: 'https://www.youtube.com/watch?v=yt000000002',
        title: 'Lagu YouTube Baru',
        channel_title: 'Channel YT',
      }),
    );
  });

  it('shows YouTube errors inline without hiding catalog results and allows retrying', async () => {
    const now = Date.now();
    const cached = makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'balon' ? [cached] : []),
    );
    vi.mocked(api.searchYouTube)
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          code: 'youtube_search_unavailable',
          message: 'Layanan pencarian YouTube sedang tidak tersedia.',
        }),
      )
      .mockResolvedValueOnce([makeYouTubeResult({ title: 'Hasil Setelah Coba Lagi' })]);

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    const youtubeSection = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    const alert = await within(youtubeSection).findByRole('alert');
    expect(within(alert).getByText('Pencarian YouTube gagal')).toBeTruthy();
    expect(
      within(alert).getByText('Layanan pencarian YouTube sedang tidak tersedia.'),
    ).toBeTruthy();
    expect(await screen.findByText('Balon Udara')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Daftar katalog lagu' })).toBeTruthy();

    fireEvent.click(within(alert).getByRole('button', { name: 'Coba lagi' }));

    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(2));
    await within(youtubeSection).findByText('Hasil Setelah Coba Lagi');
    expect(within(youtubeSection).queryByRole('alert')).toBeNull();
  });

  it('routes YouTube auth failures through reauth instead of showing a YouTube error', async () => {
    const now = Date.now();
    const onReauthRequired = vi.fn();
    const cached = makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'balon' ? [cached] : []),
    );
    vi.mocked(api.searchYouTube).mockRejectedValueOnce(
      new ApiError({ status: 401, code: 'unauthenticated', message: 'Sesi tidak valid.' }),
    );

    renderPage({ onReauthRequired });
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    await waitFor(() => expect(onReauthRequired).toHaveBeenCalledWith('Sesi tidak valid.'));
    expect(screen.queryByText('Pencarian YouTube gagal')).toBeNull();
  });

  it('clears YouTube results and returns to browse catalog when the query is cleared', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(
        params?.q
          ? [makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' })]
          : [],
      ),
    );
    vi.mocked(api.searchYouTube).mockResolvedValue([
      makeYouTubeResult({ video_id: 'yt000000003', title: 'Hasil YouTube' }),
    ]);

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    await screen.findByText('Hasil YouTube');
    const signal = vi.mocked(api.searchYouTube).mock.calls[0]?.[2]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    const catalogCallsBeforeClear = vi.mocked(api.getRoomCatalog).mock.calls.length;

    fireEvent.change(input, { target: { value: '' } });

    expect(screen.queryByRole('region', { name: 'Hasil dari YouTube' })).toBeNull();
    expect(screen.queryByText('Hasil YouTube')).toBeNull();
    expect(signal?.aborted).toBe(true);
    await waitFor(() => {
      const calls = vi.mocked(api.getRoomCatalog).mock.calls;
      expect(calls.length).toBeGreaterThan(catalogCallsBeforeClear);
      const [params] = calls[calls.length - 1]!;
      expect(params?.page).toBe(1);
      expect(params?.q).toBeUndefined();
    });
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);
  });

  it('rejects an overlong query on submit without calling YouTube', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'a'.repeat(101) } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    expect(await screen.findByText('Kata kunci maksimal 100 karakter.')).toBeTruthy();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(api.searchYouTube).not.toHaveBeenCalled();
  });

  it('auto-searches YouTube once after typing idles at three or more characters', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.searchYouTube).mockResolvedValue([
      makeYouTubeResult({ title: 'Balon YouTube' }),
    ]);

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'b' } });
    fireEvent.change(input, { target: { value: 'ba' } });
    fireEvent.change(input, { target: { value: 'bal' } });
    fireEvent.change(input, { target: { value: 'balo' } });
    fireEvent.change(input, { target: { value: 'balon' } });

    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(api.searchYouTube).toHaveBeenCalledWith(
      'balon',
      8,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await screen.findByText('Balon YouTube');
    const youtubeCalls = vi
      .mocked(api.getRoomCatalog)
      .mock.calls.filter(([params]) => params?.q !== undefined);
    expect(youtubeCalls).toHaveLength(1);
    expect(youtubeCalls[0]?.[0]?.q).toBe('balon');

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100));
    });
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);
  });

  it('does not auto-search YouTube for fewer than three characters', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    await waitForSearchEnabled();

    fireEvent.change(screen.getByLabelText('Cari lagu'), { target: { value: 'ba' } });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(api.searchYouTube).not.toHaveBeenCalled();
  });

  it('does not resend the same normalized query while in flight or after results exist', async () => {
    const now = Date.now();
    let resolveSearch!: (value: YouTubeSearchResult[]) => void;
    const pending = new Promise<YouTubeSearchResult[]>((resolve) => {
      resolveSearch = resolve;
    });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.searchYouTube).mockReturnValueOnce(pending);

    renderPage();
    await waitForSearchEnabled();

    const strip = searchStrip();
    const form = within(strip).getByRole('search');
    const input = within(strip).getByLabelText('Cari lagu');
    const button = within(strip).getByRole('button', { name: 'Cari' });

    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(form);

    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(1));

    await act(async () => {
      resolveSearch([makeYouTubeResult({ title: 'Balon YouTube' })]);
    });
    await screen.findByText('Balon YouTube');

    fireEvent.click(button);
    fireEvent.submit(form);
    fireEvent.change(input, { target: { value: '  BALON  ' } });
    fireEvent.click(button);
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);
  });

  it('shows a 429 countdown, disables YouTube controls, keeps catalog search working, and re-enables without auto-retry', async () => {
    const now = Date.now();
    const cached = makeCatalogItem({ video_id: 'lagu1234567', title: 'Lagu Lain' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'lagu lain' ? [cached] : []),
    );
    vi.mocked(api.searchYouTube)
      .mockRejectedValueOnce(
        new ApiError({
          status: 429,
          code: 'too_many_requests',
          message: 'Terlalu banyak permintaan pencarian YouTube. Coba lagi sebentar.',
          retryAfter: 3,
        }),
      )
      .mockResolvedValueOnce([makeYouTubeResult({ title: 'Hasil Setelah Cooldown' })]);

    renderPage();
    await waitForSearchEnabled();

    const strip = searchStrip();
    const form = within(strip).getByRole('search');
    const input = within(strip).getByLabelText('Cari lagu');
    const searchButton = within(strip).getByRole('button', {
      name: 'Cari',
    }) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(searchButton);

    const youtubeSection = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    const alert = await within(youtubeSection).findByRole('alert');
    expect(
      await within(alert).findByText(
        'Terlalu banyak permintaan pencarian YouTube. Coba lagi sebentar.',
      ),
    ).toBeTruthy();
    const retryButton = within(alert).getByRole('button', {
      name: 'Coba lagi',
    }) as HTMLButtonElement;
    expect(retryButton.disabled).toBe(true);
    expect(searchButton.disabled).toBe(true);
    expect(within(strip).getByText(/Coba lagi dalam [23] detik\./)).toBeTruthy();
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'lagu lain' } });
    expect(within(strip).getByText(/Coba lagi dalam [23] detik\./)).toBeTruthy();
    expect(searchButton.disabled).toBe(true);

    await waitFor(() =>
      expect(api.getRoomCatalog).toHaveBeenCalledWith(
        expect.objectContaining({ q: 'lagu lain' }),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    expect(await screen.findByText('Lagu Lain')).toBeTruthy();
    expect(searchButton.disabled).toBe(true);

    fireEvent.submit(form);
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(searchButton.disabled).toBe(false), { timeout: 5000 });
    expect(within(strip).queryByText(/Coba lagi dalam/)).toBeNull();
    expect(api.searchYouTube).toHaveBeenCalledTimes(1);

    fireEvent.click(searchButton);
    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(2));
    expect(api.searchYouTube).toHaveBeenLastCalledWith(
      'lagu lain',
      8,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(await screen.findByText('Hasil Setelah Cooldown')).toBeTruthy();
  });

  it('keeps previous YouTube results visible while a new search loads and replaces them on arrival', async () => {
    const now = Date.now();
    let resolveSecond!: (value: YouTubeSearchResult[]) => void;
    const second = new Promise<YouTubeSearchResult[]>((resolve) => {
      resolveSecond = resolve;
    });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.searchYouTube)
      .mockResolvedValueOnce([
        makeYouTubeResult({ video_id: 'old00000001', title: 'Hasil Lama' }),
      ])
      .mockReturnValueOnce(second);

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    const section = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    await within(section).findByText('Hasil Lama');

    fireEvent.change(input, { target: { value: 'balon baru' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(2));
    expect((await within(section).findAllByText('Mencari di YouTube…')).length).toBeGreaterThan(0);
    expect(within(section).getByText('Hasil Lama')).toBeTruthy();

    await act(async () => {
      resolveSecond([makeYouTubeResult({ video_id: 'new00000002', title: 'Hasil Baru' })]);
    });
    expect(await within(section).findByText('Hasil Baru')).toBeTruthy();
    expect(within(section).queryByText('Hasil Lama')).toBeNull();
  });

  it('shows the new-query error instead of stale YouTube results when a search fails', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.searchYouTube)
      .mockResolvedValueOnce([
        makeYouTubeResult({ video_id: 'old00000001', title: 'Hasil Lama' }),
      ])
      .mockRejectedValueOnce(
        new ApiError({
          status: 503,
          code: 'youtube_search_unavailable',
          message: 'Layanan pencarian YouTube sedang tidak tersedia.',
        }),
      );

    renderPage();
    await waitForSearchEnabled();

    const input = screen.getByLabelText('Cari lagu');
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    const section = await screen.findByRole('region', { name: 'Hasil dari YouTube' });
    await within(section).findByText('Hasil Lama');

    fireEvent.change(input, { target: { value: 'balon gagal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cari' }));

    const alert = await within(section).findByRole('alert');
    expect(
      await within(alert).findByText('Layanan pencarian YouTube sedang tidak tersedia.'),
    ).toBeTruthy();
    expect(within(section).queryByText('Hasil Lama')).toBeNull();
    expect(within(section).queryByRole('list', { name: 'Hasil pencarian YouTube' })).toBeNull();
  });

  it('renders the warning banner below the top bar while the timer stays in the top bar', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(
      makeActiveRoomState(now, { remaining_seconds: 120 }),
    );

    renderPage();

    const topbar = document.querySelector('.kk-tablet-topbar') as HTMLElement;
    const countdown = await within(topbar).findByTestId('room-countdown');
    await waitFor(() => expect(countdown.textContent).toMatch(/^(02:00|01:59)$/));
    const banner = await screen.findByText(/Sisa waktu sesi [12] menit\./);
    expect(topbar.contains(banner)).toBe(false);
    const notchWrap = document.querySelector('.kk-notch-wrap') as HTMLElement;
    expect(notchWrap.contains(banner)).toBe(false);
  });

  it('hides Panggil Waitress when there is no active session', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeRoomState(now, 0));

    renderPage();
    await waitFor(() => expect(api.getRoomState).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Memuat status ruangan…')).toBeNull());

    expect(screen.queryByRole('button', { name: 'Panggil Waitress' })).toBeNull();
  });

  it('shows Panggil Waitress with an active session and Batal closes without calling the API', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Panggil Waitress' });
    expect((trigger as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Panggil waitress ke Room Ruang 2\?/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Batal' }));

    expect(screen.queryByText(/Panggil waitress ke Room/)).toBeNull();
    expect(api.callWaitress).not.toHaveBeenCalled();
  });

  it('calls the waitress after confirming and shows success feedback', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Panggil Waitress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Panggil' }));

    await waitFor(() => expect(api.callWaitress).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Waitress dipanggil.')).toBeTruthy();
    expect(screen.queryByText(/Panggil waitress ke Room/)).toBeNull();
  });

  it('shows already-called feedback when a pending call already exists', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.callWaitress).mockResolvedValue({
      ...makeWaitressCall(),
      already_pending: true,
    });

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Panggil Waitress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Panggil' }));

    expect(await screen.findByText('Waitress sudah dipanggil.')).toBeTruthy();
  });

  it('shows the error inline and keeps the dialog open when calling the waitress fails', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.callWaitress).mockRejectedValue(new Error('Gagal memanggil waitress.'));

    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Panggil Waitress' }));
    fireEvent.click(screen.getByRole('button', { name: 'Panggil' }));

    expect(await screen.findByText('Gagal memanggil waitress.')).toBeTruthy();
    expect(screen.getByText(/Panggil waitress ke Room/)).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Panggil' })).toBeTruthy();
  });

  it('disables Panggil Waitress while the tablet is locked', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(
      makeActiveRoomState(now, { tablet_locked: true }),
    );

    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Panggil Waitress' });

    expect((trigger as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(trigger);
    expect(screen.queryByText(/Panggil waitress ke Room/)).toBeNull();
    expect(api.callWaitress).not.toHaveBeenCalled();
  });

  it('blurs the search input on explicit submit (button or Enter) but not on debounced auto search', async () => {
    const now = Date.now();
    const item = makeCatalogItem({ video_id: 'balon123456', title: 'Balon Udara' });
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(
        params?.q && params.q !== 'tidak ada katalog' ? [item] : [],
      ),
    );
    vi.mocked(api.searchYouTube).mockResolvedValue([
      makeYouTubeResult({ title: 'Balon YouTube' }),
    ]);

    renderPage();
    const input = await waitForSearchEnabled();
    const strip = searchStrip();
    const form = within(strip).getByRole('search');

    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'balon' } });
    fireEvent.click(within(strip).getByRole('button', { name: 'Cari' }));
    expect(document.activeElement).not.toBe(input);
    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(1));
    await screen.findByText('Balon YouTube');

    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'balon dua' } });
    fireEvent.submit(form);
    expect(document.activeElement).not.toBe(input);
    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(2));

    input.focus();
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'tidak ada katalog' } });
    await waitFor(() => expect(api.searchYouTube).toHaveBeenCalledTimes(3), { timeout: 3000 });
    expect(document.activeElement).toBe(input);
  });

  it('does not submit or blur while Enter is pressed during IME composition', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));
    vi.mocked(api.getRoomCatalog).mockImplementation(async (params) =>
      makeCatalogResponse(params?.q === 'balon' ? [makeCatalogItem()] : []),
    );

    renderPage();
    const input = await waitForSearchEnabled();
    input.focus();
    fireEvent.change(input, { target: { value: 'balon' } });

    expect(fireEvent.keyDown(input, { key: 'Enter', isComposing: true })).toBe(false);
    expect(fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(api.searchYouTube).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(true);
  });

  it('does not render a volume control in the now-playing bar', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage();
    await screen.findByTestId('room-countdown');

    const player = screen.getByRole('contentinfo', { name: 'Pemutar lagu' });
    expect(within(player).queryByRole('slider')).toBeNull();
    expect(within(player).queryByLabelText('Volume pemutar')).toBeNull();
    expect(within(player).queryByText('Volume')).toBeNull();
    expect(within(player).queryByText(/%/)).toBeNull();
    expect(document.querySelector('.kk-playerbar-volume')).toBeNull();
  });

  it('collapses and expands the sidebar, persists the state, and condenses its controls to an icon rail', async () => {
    const now = Date.now();
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    const first = renderPage();
    const toggle = await screen.findByRole('button', { name: 'Ciutkan sidebar' });
    const sidebar = document.querySelector('.kk-tablet-sidebar') as HTMLElement;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(sidebar.id);
    expect(first.container.querySelector('.kk-tablet-app')?.className).not.toContain(
      'kk-tablet-app-collapsed',
    );
    expect(within(sidebar).getByText('Ruang 2')).toBeTruthy();
    expect(within(sidebar).getByText('Karaoke Harmoni · karaoke-harmoni')).toBeTruthy();
    expect(within(sidebar).getByText('Tahan lama untuk melepas')).toBeTruthy();
    const expandedWaitress = within(sidebar).getByRole('button', { name: 'Panggil Waitress' });
    expect(expandedWaitress.textContent).toBe('Panggil Waitress');

    fireEvent.click(toggle);

    expect(window.localStorage.getItem('kk.tablet.sidebar.collapsed')).toBe('1');
    expect(first.container.querySelector('.kk-tablet-app')?.className).toContain(
      'kk-tablet-app-collapsed',
    );
    const collapsedToggle = within(sidebar).getByRole('button', { name: 'Buka sidebar' });
    expect(collapsedToggle.getAttribute('aria-expanded')).toBe('false');
    expect(collapsedToggle.textContent).toBe('');
    expect(within(sidebar).queryByText('Ruang 2')).toBeNull();
    expect(within(sidebar).queryByText('Karaoke Harmoni · karaoke-harmoni')).toBeNull();
    expect(within(sidebar).queryByText('Tahan lama untuk melepas')).toBeNull();
    expect(within(sidebar).getByText('R')).toBeTruthy();
    const identity = within(sidebar).getByRole('button', {
      name: /Ruang 2\. Tahan lama untuk melepas tablet\./,
    });
    expect(identity.getAttribute('title')).toBe('Ruang 2');
    const waitress = within(sidebar).getByRole('button', { name: 'Panggil Waitress' });
    expect(waitress.textContent).toBe('');
    expect(waitress.getAttribute('title')).toBe('Panggil waitress ke ruangan ini.');
    expect(within(sidebar).queryByText('Panggil Waitress')).toBeNull();

    first.unmount();
    renderPage();
    const restoredToggle = await screen.findByRole('button', { name: 'Buka sidebar' });
    expect(restoredToggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.kk-tablet-app')?.className).toContain(
      'kk-tablet-app-collapsed',
    );
  });

  it('keeps the long-press unpair gesture on the collapsed room identity', async () => {
    const now = Date.now();
    const onUnpair = vi.fn();
    window.localStorage.setItem('kk.tablet.sidebar.collapsed', '1');
    vi.mocked(api.getRoomState).mockResolvedValue(makeActiveRoomState(now));

    renderPage({ onUnpair });
    const identity = await screen.findByRole('button', {
      name: /Ruang 2\. Tahan lama untuk melepas tablet\./,
    });
    expect(identity.getAttribute('title')).toBe('Ruang 2');

    vi.useFakeTimers();
    try {
      fireEvent.pointerDown(identity);
      act(() => {
        vi.advanceTimersByTime(800);
      });
      expect(screen.getByText('Lepas tablet dari ruangan?')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Lepas Tablet' }));
      await act(async () => {
        await Promise.resolve();
      });
      expect(onUnpair).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
