// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiError } from '@karaoke/api-client';
import type { RealtimeClient, RealtimeOptions } from '@karaoke/api-client';
import type { WaitressCall } from '@karaoke/shared';
import { ToastProvider } from '@karaoke/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { WaitressCallNotifier } from './WaitressCallNotifier';

vi.mock('../api', () => ({
  api: {
    getToken: vi.fn(() => 'portal-token'),
    listWaitressCalls: vi.fn(),
    resolveWaitressCall: vi.fn(),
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

const audio = vi.hoisted(() => ({
  oscillatorsStarted: 0,
}));

class FakeAudioParam {
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class FakeAudioNode {
  connect = vi.fn();
}

class FakeOscillator extends FakeAudioNode {
  type = 'sine';
  frequency = new FakeAudioParam();
  start = vi.fn(() => {
    audio.oscillatorsStarted += 1;
  });
  stop = vi.fn();
}

class FakeGain extends FakeAudioNode {
  gain = new FakeAudioParam();
}

class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  resume = vi.fn(() => Promise.resolve());
  createOscillator = () => new FakeOscillator();
  createGain = () => new FakeGain();
}

const call: WaitressCall = {
  id: 'wc1',
  room_id: 'room-1',
  room_name: 'Ruang 1',
  session_id: 's1',
  device_id: 'd1',
  status: 'pending',
  requested_at: '2026-12-19T10:00:00+07:00',
  resolved_at: null,
  resolved_by_user_id: null,
  resolved_by_name: null,
  resolution: null,
};

let realtimeOptions: RealtimeOptions | null = null;

function renderNotifier(role: 'owner' | 'cashier') {
  return render(
    <ToastProvider>
      <WaitressCallNotifier role={role} />
    </ToastProvider>,
  );
}

function emitWaitressEvent(action: 'called' | 'resolved', payloadCall: WaitressCall) {
  act(() => {
    realtimeOptions?.onEvent?.({
      channel: 'private-site.waitress',
      event: 'waitress.call',
      data: {
        action,
        call: payloadCall,
        room: { id: payloadCall.room_id, name: payloadCall.room_name },
        server_time: '2026-12-19T10:00:00+07:00',
      },
    });
  });
}

beforeEach(() => {
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  audio.oscillatorsStarted = 0;
  realtimeOptions = null;
  vi.mocked(api.getToken).mockReturnValue('portal-token');
  vi.mocked(api.listWaitressCalls).mockResolvedValue([]);
  vi.mocked(api.resolveWaitressCall).mockResolvedValue({ ...call, status: 'resolved' });
  realtimeMock.create.mockImplementation((options: RealtimeOptions): RealtimeClient => {
    realtimeOptions = options;
    return {
      start: vi.fn(() => options.onStatus?.('connected')),
      stop: vi.fn(),
      getStatus: () => 'connected',
    };
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('WaitressCallNotifier', () => {
  it('shows existing pending calls and chimes once for a cashier on load', async () => {
    vi.mocked(api.listWaitressCalls).mockResolvedValue([call]);

    renderNotifier('cashier');

    const region = await screen.findByRole('region', { name: 'Panggilan waitress' });
    expect(within(region).getByText('Ruang 1')).toBeTruthy();
    expect(within(region).getByText(/Dipanggil/)).toBeTruthy();
    expect(audio.oscillatorsStarted).toBe(2);
    expect(await screen.findByText('Ada 1 panggilan waitress menunggu.')).toBeTruthy();
  });

  it('shows existing pending calls to an owner without sound or toast', async () => {
    vi.mocked(api.listWaitressCalls).mockResolvedValue([call]);

    renderNotifier('owner');

    const region = await screen.findByRole('region', { name: 'Panggilan waitress' });
    expect(within(region).getByText('Ruang 1')).toBeTruthy();
    expect(audio.oscillatorsStarted).toBe(0);
    expect(screen.queryByText(/panggilan waitress menunggu/)).toBeNull();
  });

  it('resolves a call, removes it from the list and reports success', async () => {
    vi.mocked(api.listWaitressCalls).mockResolvedValue([call]);

    renderNotifier('owner');
    const region = await screen.findByRole('region', { name: 'Panggilan waitress' });
    fireEvent.click(
      within(region).getByRole('button', { name: 'Tandai selesai panggilan Ruang 1' }),
    );

    await waitFor(() => expect(api.resolveWaitressCall).toHaveBeenCalledWith('wc1'));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Panggilan waitress' })).toBeNull(),
    );
    expect(await screen.findByText('Panggilan waitress Ruang 1 selesai.')).toBeTruthy();
  });

  it('removes a call when another staff member already resolved it', async () => {
    vi.mocked(api.listWaitressCalls).mockResolvedValue([call]);
    vi.mocked(api.resolveWaitressCall).mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'operation_rejected',
        message: 'Panggilan waitress sudah diselesaikan.',
      }),
    );

    renderNotifier('cashier');
    const region = await screen.findByRole('region', { name: 'Panggilan waitress' });
    fireEvent.click(
      within(region).getByRole('button', { name: 'Tandai selesai panggilan Ruang 1' }),
    );

    expect(
      await screen.findByText('Panggilan waitress Ruang 1 sudah diselesaikan.'),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Panggilan waitress' })).toBeNull();
  });

  it('adds a realtime call with toast and sound for a cashier', async () => {
    renderNotifier('cashier');
    await waitFor(() => expect(api.listWaitressCalls).toHaveBeenCalled());
    expect(realtimeOptions?.channels).toEqual(['site.waitress']);

    emitWaitressEvent('called', call);

    expect(await screen.findByText('Waitress dipanggil di Ruang 1.')).toBeTruthy();
    expect(screen.getByText('Ruang 1')).toBeTruthy();
    expect(audio.oscillatorsStarted).toBe(2);

    emitWaitressEvent('resolved', { ...call, status: 'resolved' });

    expect(screen.queryByRole('region', { name: 'Panggilan waitress' })).toBeNull();
  });

  it('updates the list on realtime calls for an owner without sound or toast', async () => {
    renderNotifier('owner');
    await waitFor(() => expect(api.listWaitressCalls).toHaveBeenCalled());

    emitWaitressEvent('called', call);

    expect(await screen.findByText('Ruang 1')).toBeTruthy();
    expect(audio.oscillatorsStarted).toBe(0);
    expect(screen.queryByText(/Waitress dipanggil di/)).toBeNull();
  });

  it('falls back to polling when realtime is not connected', async () => {
    vi.useFakeTimers();
    realtimeMock.create.mockImplementation((options: RealtimeOptions): RealtimeClient => {
      realtimeOptions = options;
      return {
        start: vi.fn(() => options.onStatus?.('polling')),
        stop: vi.fn(),
        getStatus: () => 'polling',
      };
    });
    vi.mocked(api.listWaitressCalls)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([call]);

    renderNotifier('cashier');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(api.listWaitressCalls).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(api.listWaitressCalls).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Ruang 1')).toBeTruthy();
    expect(audio.oscillatorsStarted).toBe(2);
    expect(screen.getByText('Waitress dipanggil di Ruang 1.')).toBeTruthy();
  });

  it('repeats a gentle reminder for a cashier while pending and stops after resolve', async () => {
    vi.useFakeTimers();
    vi.mocked(api.listWaitressCalls)
      .mockResolvedValueOnce([call])
      .mockResolvedValueOnce([call])
      .mockResolvedValue([]);

    renderNotifier('cashier');
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(audio.oscillatorsStarted).toBe(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(audio.oscillatorsStarted).toBe(4);

    fireEvent.click(screen.getByRole('button', { name: 'Tandai selesai panggilan Ruang 1' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole('region', { name: 'Panggilan waitress' })).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });
    expect(audio.oscillatorsStarted).toBe(4);
  });
});
