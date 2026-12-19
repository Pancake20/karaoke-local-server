import type { RoomState } from '../shared/types';

export interface FakeTimerEntry {
  id: number;
  fn: () => void;
  ms: number;
}

export interface FakeTimers {
  setTimeoutFn: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;
  pending: Map<number, FakeTimerEntry>;
  entries: () => FakeTimerEntry[];
  nextEntry: () => FakeTimerEntry | null;
  runNext: () => FakeTimerEntry | null;
}

export function createFakeTimers(): FakeTimers {
  let nextId = 1;
  const pending = new Map<number, FakeTimerEntry>();
  const setTimeoutFn = (fn: () => void, ms: number): ReturnType<typeof setTimeout> => {
    const id = nextId++;
    pending.set(id, { id, fn, ms });
    return id as unknown as ReturnType<typeof setTimeout>;
  };
  const clearTimeoutFn = (handle: ReturnType<typeof setTimeout>): void => {
    pending.delete(handle as unknown as number);
  };
  const entries = () => [...pending.values()].sort((a, b) => a.id - b.id);
  const nextEntry = () => entries()[0] ?? null;
  const runNext = (): FakeTimerEntry | null => {
    const entry = nextEntry();
    if (!entry) return null;
    pending.delete(entry.id);
    entry.fn();
    return entry;
  };
  return { setTimeoutFn, clearTimeoutFn, pending, entries, nextEntry, runNext };
}

export async function flushPromises(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

export function makeRoomState(overrides: Partial<RoomState> = {}): RoomState {
  return {
    room: { id: 'room-1', name: 'Ruang 1' },
    session: { id: 'session-1', status: 'active' },
    remaining_seconds: 1800,
    queue: [],
    playback: {
      status: 'idle',
      current_item: null,
      position_seconds: 0,
      volume: 70,
      updated_at: null,
    },
    ...overrides,
  };
}

export interface FakeSocketLike {
  url: string;
  readyState: number;
  sent: string[];
  closed: Array<{ code?: number; reason?: string }>;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  emitMessage(payload: unknown): void;
  emitClose(): void;
}

export function createFakeSocketClass() {
  const sockets: FakeSocketLike[] = [];
  class FakeWebSocket implements FakeSocketLike {
    url: string;
    readyState = 1;
    sent: string[] = [];
    closed: Array<{ code?: number; reason?: string }> = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(url: string) {
      this.url = url;
      sockets.push(this);
    }
    send(data: string): void {
      this.sent.push(data);
    }
    close(code?: number, reason?: string): void {
      this.closed.push({ code, reason });
      this.readyState = 3;
    }
    emitMessage(payload: unknown): void {
      this.onmessage?.({ data: typeof payload === 'string' ? payload : JSON.stringify(payload) });
    }
    emitClose(): void {
      this.readyState = 3;
      this.onclose?.();
    }
  }
  return { sockets, WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket };
}
