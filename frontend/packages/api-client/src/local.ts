import { API_PREFIXES, BROADCAST_AUTH_PATH } from '@karaoke/shared';
import type {
  Branding,
  BrandingInput,
  Dashboard,
  DeviceRow,
  DeviceType,
  EnqueueInput,
  LicenseInfo,
  LocalHealthResponse,
  LocalUser,
  LocalUserInput,
  LoginResponse,
  PairDeviceInput,
  PairDeviceResponse,
  PairingCodeResponse,
  PlaybackCommand,
  PlaybackReport,
  PlaybackSource,
  PlaybackState,
  QueueItem,
  ReportGroupBy,
  ReportResponse,
  Room,
  RoomCatalogResponse,
  RoomCatalogSort,
  RoomInput,
  RoomState,
  RoomType,
  RoomTypeInput,
  SessionEndInput,
  SessionEndResponse,
  SessionExtendInput,
  SessionExtendResponse,
  SessionStartInput,
  SessionStartResponse,
  Transaction,
  WaitressCall,
  WaitressCallResponse,
  WaitressCallStatus,
  YouTubeSearchResult,
} from '@karaoke/shared';
import { HttpClient } from './http';
import type { FetchLike, HttpMethod, QueryValue } from './http';

export interface LocalClientOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  token?: string | null;
}

interface RequestParams {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, QueryValue>;
  token?: string | null;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface ChannelAuthInput {
  socket_id: string;
  channel_name: string;
}

export interface LocalMeResponse {
  user: LocalUser;
  license: LicenseInfo;
}

function idempotencyHeaders(idempotencyKey?: string): Record<string, string> {
  return idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {};
}

export class LocalClient {
  private readonly http: HttpClient;
  private token: string | null;

  constructor(options: LocalClientOptions = {}) {
    this.http = new HttpClient({
      baseUrl: options.baseUrl ?? '',
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
    });
    this.token = options.token ?? null;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private request<T>(path: string, params: RequestParams = {}): Promise<T> {
    const token = params.token !== undefined ? params.token : this.token;
    return this.http.request<T>({
      method: params.method ?? 'GET',
      path: `${API_PREFIXES.local}${path}`,
      body: params.body,
      query: params.query,
      token,
      headers: params.headers,
      signal: params.signal,
    });
  }

  /* ------------------------------- Public ------------------------------- */

  getHealth(): Promise<LocalHealthResponse> {
    return this.request<LocalHealthResponse>('/health', { token: null });
  }

  login(email: string, password: string): Promise<LoginResponse<LocalUser>> {
    return this.request<LoginResponse<LocalUser>>('/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
  }

  logout(): Promise<{ message: string }> {
    return this.request<{ message: string }>('/logout', { method: 'POST' });
  }

  me(): Promise<LocalMeResponse> {
    return this.request<LocalMeResponse>('/me');
  }

  pairDevice(input: PairDeviceInput): Promise<PairDeviceResponse> {
    return this.request<PairDeviceResponse>('/devices/pair', {
      method: 'POST',
      body: input,
      token: null,
    });
  }

  /* ------------------------------- License ------------------------------ */

  getLicense(): Promise<LicenseInfo> {
    return this.request<LicenseInfo>('/license');
  }

  refreshLicense(): Promise<LicenseInfo> {
    return this.request<LicenseInfo>('/license/refresh', { method: 'POST' });
  }

  /* ------------------------------ Dashboard ----------------------------- */

  getDashboard(): Promise<Dashboard> {
    return this.request<Dashboard>('/dashboard');
  }

  /* --------------------------- Rooms & types ---------------------------- */

  listRooms(): Promise<Room[]> {
    return this.request<Room[]>('/rooms');
  }

  getRoom(id: string): Promise<Room> {
    return this.request<Room>(`/rooms/${encodeURIComponent(id)}`);
  }

  createRoom(input: RoomInput): Promise<Room> {
    return this.request<Room>('/rooms', { method: 'POST', body: input });
  }

  updateRoom(id: string, input: Partial<RoomInput>): Promise<Room> {
    return this.request<Room>(`/rooms/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
  }

  deleteRoom(id: string): Promise<void> {
    return this.request<void>(`/rooms/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  toggleRoomLock(id: string): Promise<Room> {
    return this.request<Room>(`/rooms/${encodeURIComponent(id)}/toggle-lock`, { method: 'POST' });
  }

  listRoomTypes(): Promise<RoomType[]> {
    return this.request<RoomType[]>('/room-types');
  }

  createRoomType(input: RoomTypeInput): Promise<RoomType> {
    return this.request<RoomType>('/room-types', { method: 'POST', body: input });
  }

  updateRoomType(id: string, input: Partial<RoomTypeInput>): Promise<RoomType> {
    return this.request<RoomType>(`/room-types/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  }

  deleteRoomType(id: string): Promise<void> {
    return this.request<void>(`/room-types/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /* -------------------------- Devices & pairing ------------------------- */

  createPairingCode(roomId: string): Promise<PairingCodeResponse> {
    return this.request<PairingCodeResponse>(`/rooms/${encodeURIComponent(roomId)}/pairing-code`, {
      method: 'POST',
    });
  }

  listDevices(): Promise<DeviceRow[]> {
    return this.request<DeviceRow[]>('/devices');
  }

  revokeDevice(roomId: string, deviceType: DeviceType): Promise<void> {
    return this.request<void>(
      `/rooms/${encodeURIComponent(roomId)}/devices/${encodeURIComponent(deviceType)}`,
      { method: 'DELETE' },
    );
  }

  /* ------------------------- Room (device token) ------------------------ */

  getRoomState(): Promise<RoomState> {
    return this.request<RoomState>('/room/state');
  }

  getRoomCatalog(
    params: { q?: string; page?: number; per_page?: number; sort?: RoomCatalogSort } = {},
    options: { signal?: AbortSignal } = {},
  ): Promise<RoomCatalogResponse> {
    return this.request<RoomCatalogResponse>('/room/catalog', {
      query: { q: params.q, page: params.page, per_page: params.per_page, sort: params.sort },
      signal: options.signal,
    });
  }

  searchYouTube(
    query: string,
    maxResults = 5,
    options: { signal?: AbortSignal } = {},
  ): Promise<YouTubeSearchResult[]> {
    return this.request<YouTubeSearchResult[]>('/room/youtube/search', {
      query: { q: query, maxResults },
      signal: options.signal,
    });
  }

  getPlaybackSource(videoId: string): Promise<PlaybackSource> {
    return this.request<PlaybackSource>(`/room/playback/source/${encodeURIComponent(videoId)}`);
  }

  enqueueSong(input: EnqueueInput): Promise<QueueItem> {
    return this.request<QueueItem>('/room/queue', { method: 'POST', body: input });
  }

  removeQueueItem(itemId: string): Promise<void> {
    return this.request<void>(`/room/queue/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
  }

  sendPlaybackCommand(command: PlaybackCommand): Promise<PlaybackState> {
    return this.request<PlaybackState>('/room/playback', { method: 'POST', body: command });
  }

  reportPlaybackState(report: PlaybackReport): Promise<void> {
    return this.request<void>('/room/playback/state', { method: 'POST', body: report });
  }

  callWaitress(): Promise<WaitressCallResponse> {
    return this.request<WaitressCallResponse>('/room/waitress-calls', { method: 'POST' });
  }

  broadcastingAuth(input: ChannelAuthInput, token?: string | null): Promise<{ auth: string }> {
    return this.http.request<{ auth: string }>({
      method: 'POST',
      path: BROADCAST_AUTH_PATH,
      form: { socket_id: input.socket_id, channel_name: input.channel_name },
      token: token !== undefined ? token : this.token,
    });
  }

  /* ------------------------------- Sessions ----------------------------- */

  startSession(
    input: SessionStartInput,
    options: { idempotencyKey?: string } = {},
  ): Promise<SessionStartResponse> {
    return this.request<SessionStartResponse>('/sessions/start', {
      method: 'POST',
      body: input,
      headers: idempotencyHeaders(options.idempotencyKey),
    });
  }

  extendSession(
    sessionId: string,
    input: SessionExtendInput,
    options: { idempotencyKey?: string } = {},
  ): Promise<SessionExtendResponse> {
    return this.request<SessionExtendResponse>(`/sessions/${encodeURIComponent(sessionId)}/extend`, {
      method: 'POST',
      body: input,
      headers: idempotencyHeaders(options.idempotencyKey),
    });
  }

  endSession(
    sessionId: string,
    input: SessionEndInput = {},
    options: { idempotencyKey?: string } = {},
  ): Promise<SessionEndResponse> {
    return this.request<SessionEndResponse>(`/sessions/${encodeURIComponent(sessionId)}/end`, {
      method: 'POST',
      body: input,
      headers: idempotencyHeaders(options.idempotencyKey),
    });
  }

  /* ---------------------------- Waitress calls -------------------------- */

  listWaitressCalls(status?: WaitressCallStatus | 'all'): Promise<WaitressCall[]> {
    return this.request<WaitressCall[]>('/waitress-calls', { query: { status } });
  }

  resolveWaitressCall(id: string): Promise<WaitressCall> {
    return this.request<WaitressCall>(`/waitress-calls/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
    });
  }

  /* ------------------------ Transactions & reports ---------------------- */

  listTransactions(params: { from?: string; to?: string; limit?: number } = {}): Promise<Transaction[]> {
    return this.request<Transaction[]>('/transactions', {
      query: { from: params.from, to: params.to, limit: params.limit },
    });
  }

  getReport(params: { from: string; to: string; group_by: ReportGroupBy }): Promise<ReportResponse> {
    return this.request<ReportResponse>('/reports', {
      query: { from: params.from, to: params.to, group_by: params.group_by },
    });
  }

  /* -------------------------------- Users ------------------------------- */

  listUsers(): Promise<LocalUser[]> {
    return this.request<LocalUser[]>('/users');
  }

  createUser(input: LocalUserInput): Promise<LocalUser> {
    return this.request<LocalUser>('/users', { method: 'POST', body: input });
  }

  updateUser(id: string, input: Partial<LocalUserInput>): Promise<LocalUser> {
    return this.request<LocalUser>(`/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: input });
  }

  deleteUser(id: string): Promise<void> {
    return this.request<void>(`/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /* ------------------------ Branding (additive) ------------------------- */

  getBranding(): Promise<Branding> {
    return this.request<Branding>('/branding');
  }

  updateBranding(input: BrandingInput): Promise<Branding> {
    return this.request<Branding>('/branding', { method: 'PUT', body: input });
  }

  uploadBrandingLogo(file: File): Promise<Branding> {
    const formData = new FormData();
    formData.append('logo', file);
    return this.request<Branding>('/branding/logo', { method: 'POST', body: formData });
  }

  deleteBrandingLogo(): Promise<Branding> {
    return this.request<Branding>('/branding/logo', { method: 'DELETE' });
  }
}

export function createLocalClient(options: LocalClientOptions = {}): LocalClient {
  return new LocalClient(options);
}

export interface PairDeviceRequestOptions {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

/** Standalone public auth helper for pairing a device without a portal session. */
export function pairDevice(
  input: PairDeviceInput,
  options: PairDeviceRequestOptions = {},
): Promise<PairDeviceResponse> {
  const http = new HttpClient({
    baseUrl: options.baseUrl ?? '',
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });
  return http.request<PairDeviceResponse>({
    method: 'POST',
    path: `${API_PREFIXES.local}/devices/pair`,
    body: input,
  });
}
