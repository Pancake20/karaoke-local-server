import type { RealtimeStatus } from '../shared/ipc';

export interface PusherMessage {
  event: string;
  data: unknown;
  channel?: string;
}

export function parsePusherData(data: unknown): unknown {
  if (typeof data !== 'string') return data;
  if (!data) return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}

export function parsePusherMessage(raw: unknown): PusherMessage | null {
  let parsed: unknown;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  } else {
    parsed = raw;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.event !== 'string' || !record.event) return null;
  const message: PusherMessage = {
    event: record.event,
    data: parsePusherData(record.data),
  };
  if (typeof record.channel === 'string') message.channel = record.channel;
  return message;
}

export function buildRealtimeUrl(wsBase: string, key: string): string {
  const base = wsBase.trim().replace(/\/+$/, '');
  if (/\/app\//.test(base)) return base;
  return `${base}/app/${encodeURIComponent(key)}?protocol=7&client=js&version=8.4.0`;
}

export interface ReconnectDelayOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  random?: () => number;
}

export function computeReconnectDelay(attempt: number, options: ReconnectDelayOptions = {}): number {
  const base = options.baseDelayMs ?? 1_000;
  const max = options.maxDelayMs ?? 30_000;
  const jitterRatio = options.jitterRatio ?? 0.2;
  const random = options.random ?? Math.random;
  const safeAttempt = Math.max(0, Math.min(attempt, 10));
  const raw = Math.min(max, base * 2 ** safeAttempt);
  const jitter = raw * jitterRatio * Math.max(0, Math.min(1, random()));
  return Math.round(Math.min(max, raw + jitter));
}

export interface RealtimeClientOptions {
  wsUrl: string;
  key: string;
  channelName: string;
  authorize: (socketId: string, channelName: string) => Promise<string>;
  onEvent: (event: string, data: unknown) => void;
  onStatus: (status: RealtimeStatus) => void;
  onConnected?: () => void;
  onAuthFailure?: (message: string) => void;
  /** Dipanggil saat server menolak aplikasi/channel (mis. 4001 key salah/berubah). */
  onRejected?: (code: number) => void;
  WebSocketImpl?: typeof WebSocket;
  baseDelayMs?: number;
  maxDelayMs?: number;
  connectTimeoutMs?: number;
  authTimeoutMs?: number;
  random?: () => number;
  setTimeoutFn?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void;
}

type TimerHandle = ReturnType<typeof setTimeout>;

export class RealtimeClient {
  private readonly options: RealtimeClientOptions;
  private readonly url: string;
  private ws: WebSocket | null = null;
  private stopped = true;
  private status: RealtimeStatus = 'disabled';
  private attempt = 0;
  private reconnectTimer: TimerHandle | null = null;
  private connectTimer: TimerHandle | null = null;
  private authTimer: TimerHandle | null = null;
  private subscribed = false;

  constructor(options: RealtimeClientOptions) {
    this.options = options;
    this.url = buildRealtimeUrl(options.wsUrl, options.key);
  }

  getStatus(): RealtimeStatus {
    return this.status;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.subscribed = false;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        ws.close(1000, 'client stop');
      } catch {
        /* ignore */
      }
    }
    this.setStatus('disabled');
  }

  private setStatus(next: RealtimeStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.options.onStatus(next);
  }

  private get timers() {
    return {
      setTimeoutFn: this.options.setTimeoutFn ?? setTimeout,
      clearTimeoutFn: this.options.clearTimeoutFn ?? clearTimeout,
    };
  }

  private clearTimers(): void {
    const { clearTimeoutFn } = this.timers;
    if (this.reconnectTimer) clearTimeoutFn(this.reconnectTimer);
    this.reconnectTimer = null;
    this.clearHandshakeTimers();
  }

  private clearHandshakeTimers(): void {
    const { clearTimeoutFn } = this.timers;
    if (this.connectTimer) clearTimeoutFn(this.connectTimer);
    if (this.authTimer) clearTimeoutFn(this.authTimer);
    this.connectTimer = null;
    this.authTimer = null;
  }

  private connect(): void {
    if (this.stopped) return;
    this.clearHandshakeTimers();
    this.setStatus('connecting');
    const WebSocketImpl = this.options.WebSocketImpl ?? WebSocket;
    let ws: WebSocket;
    try {
      ws = new WebSocketImpl(this.url);
    } catch (error) {
      console.log(`[realtime] gagal membuat koneksi: ${error instanceof Error ? error.message : 'unknown'}`);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.subscribed = false;

    const { setTimeoutFn } = this.timers;
    const connectTimeout = this.options.connectTimeoutMs ?? 15_000;
    this.connectTimer = setTimeoutFn(() => {
      if (this.ws === ws && !this.subscribed) {
        console.log('[realtime] timeout koneksi/subscribe');
        this.dropSocket(ws, 4000);
      }
    }, connectTimeout);

    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws) return;
      this.handleRawMessage(ws, event.data);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.subscribed = false;
      this.clearHandshakeTimers();
      if (this.stopped) return;
      this.setStatus('disconnected');
      this.scheduleReconnect();
    };
    ws.onerror = () => {
      // onclose akan menangani reconnect; error hanya dicatat agar tidak membanjiri log.
    };
  }

  private dropSocket(ws: WebSocket, code: number): void {
    if (this.ws !== ws) return;
    try {
      ws.close(code, 'reconnect');
    } catch {
      /* ignore */
    }
    // Sebagian implementasi tidak memicu onclose setelah close gagal.
    this.ws = null;
    this.subscribed = false;
    this.clearHandshakeTimers();
    if (this.stopped) return;
    this.setStatus('disconnected');
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delay = computeReconnectDelay(this.attempt, {
      baseDelayMs: this.options.baseDelayMs,
      maxDelayMs: this.options.maxDelayMs,
      random: this.options.random,
    });
    this.attempt += 1;
    const { setTimeoutFn, clearTimeoutFn } = this.timers;
    if (this.reconnectTimer) clearTimeoutFn(this.reconnectTimer);
    console.log(`[realtime] reconnect dalam ${delay} ms (percobaan ${this.attempt})`);
    this.reconnectTimer = setTimeoutFn(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private send(payload: Record<string, unknown>): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }

  private handleRawMessage(ws: WebSocket, raw: unknown): void {
    const message = parsePusherMessage(raw);
    if (!message) return;
    const { event, data, channel } = message;

    if (event === 'pusher:connection_established') {
      const payload = parsePusherData(data) as Record<string, unknown> | null;
      const socketId = payload && typeof payload.socket_id === 'string' ? payload.socket_id : null;
      if (!socketId) {
        this.dropSocket(ws, 4000);
        return;
      }
      void this.authorizeAndSubscribe(ws, socketId);
      return;
    }

    if (event === 'pusher:ping') {
      this.send({ event: 'pusher:pong', data: {} });
      return;
    }

    if (event === 'pusher:error') {
      const payload = parsePusherData(data) as Record<string, unknown> | null;
      const code = payload && typeof payload.code === 'number' ? payload.code : null;
      console.log(`[realtime] pusher error${code !== null ? ` (${code})` : ''}`);
      if (code !== null) this.options.onRejected?.(code);
      if (code !== null && code >= 4000 && code < 4100) {
        this.dropSocket(ws, code);
      }
      return;
    }

    if (event === 'pusher_internal:subscription_succeeded') {
      if (channel && channel !== this.options.channelName) return;
      this.subscribed = true;
      this.attempt = 0;
      const { clearTimeoutFn } = this.timers;
      if (this.connectTimer) {
        clearTimeoutFn(this.connectTimer);
        this.connectTimer = null;
      }
      this.setStatus('connected');
      this.options.onConnected?.();
      return;
    }

    if (event === 'pusher_internal:subscription_error') {
      if (channel && channel !== this.options.channelName) return;
      console.log('[realtime] subscription ditolak server');
      this.options.onRejected?.(4001);
      this.dropSocket(ws, 4001);
      return;
    }

    if (channel && channel !== this.options.channelName) return;
    if (event.startsWith('pusher:') || event.startsWith('pusher_internal:')) return;
    this.options.onEvent(event, data);
  }

  private async authorizeAndSubscribe(ws: WebSocket, socketId: string): Promise<void> {
    const { setTimeoutFn, clearTimeoutFn } = this.timers;
    const authTimeoutMs = this.options.authTimeoutMs ?? 10_000;
    try {
      const auth = await new Promise<string>((resolve, reject) => {
        let settled = false;
        this.authTimer = setTimeoutFn(() => {
          if (settled) return;
          settled = true;
          reject(new Error('timeout otorisasi channel'));
        }, authTimeoutMs);
        this.options
          .authorize(socketId, this.options.channelName)
          .then((value) => {
            if (settled) return;
            settled = true;
            if (this.authTimer) {
              clearTimeoutFn(this.authTimer);
              this.authTimer = null;
            }
            resolve(value);
          })
          .catch((error) => {
            if (settled) return;
            settled = true;
            if (this.authTimer) {
              clearTimeoutFn(this.authTimer);
              this.authTimer = null;
            }
            reject(error);
          });
      });
      if (this.stopped || this.ws !== ws) return;
      this.send({
        event: 'pusher:subscribe',
        data: { auth, channel: this.options.channelName },
      });
    } catch (error) {
      if (this.stopped || this.ws !== ws) return;
      const message = error instanceof Error ? error.message : 'otorisasi gagal';
      console.log(`[realtime] ${message}`);
      this.options.onAuthFailure?.(message);
      this.dropSocket(ws, 4001);
    }
  }
}
