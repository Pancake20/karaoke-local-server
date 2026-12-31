export type IsoDateString = string;
export type Uuid = string;

export type CloudRole = 'superadmin';
export type LocalRole = 'owner' | 'cashier';
export type UserRole = CloudRole | LocalRole;

export interface CloudUser {
  id: Uuid;
  name: string;
  email: string;
  role: CloudRole;
  is_active: boolean;
  created_at: IsoDateString;
}

export interface LocalUser {
  id: Uuid;
  name: string;
  email: string;
  role: LocalRole;
  is_active: boolean;
  created_at: IsoDateString;
}

export interface LoginResponse<User> {
  token: string;
  user: User;
}

export interface HealthResponse {
  service: string;
  status: 'ok' | 'degraded' | (string & {});
  database: boolean;
  cache: boolean;
  version: string;
  error: string | null;
}

export interface LocalHealthResponse extends HealthResponse {
  license_status: string;
  license_can_start_session: boolean;
}

export interface ApiErrorEnvelope {
  success: false;
  code: string;
  message: string;
  errors?: Record<string, string[]>;
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, string[]>;
  };
  meta?: {
    request_id?: string;
    server_time?: string;
  };
}

/* ---------------------------------- Cloud --------------------------------- */

export type TenantStatus = 'active' | 'suspended' | 'cancelled';

export interface Tenant {
  id: Uuid;
  name: string;
  contact_email: string;
  status: TenantStatus;
  site_count: number;
  created_at: IsoDateString;
}

export interface TenantInput {
  name: string;
  contact_email: string;
  status: TenantStatus;
}

export interface Plan {
  id: Uuid;
  name: string;
  max_rooms: number;
  price_monthly: number;
  features: string[];
}

export interface PlanInput {
  name: string;
  max_rooms: number;
  price_monthly: number;
  features: string[];
}

export type SiteStatus = 'active' | 'suspended' | 'cancelled';

export interface Site {
  id: Uuid;
  tenant_id: Uuid;
  tenant_name?: string;
  name: string;
  site_code: string;
  max_rooms: number;
  status: SiteStatus;
  plan_id: Uuid;
  plan_name?: string;
  last_heartbeat_at: IsoDateString | null;
  devices_online: number;
  active_rooms: number;
  created_at: IsoDateString;
  license?: LicenseDocument;
  site_token?: string;
}

export interface SiteInput {
  tenant_id: Uuid;
  plan_id: Uuid;
  name: string;
  site_code: string;
  max_rooms: number;
  status: SiteStatus;
}

export type SubscriptionStatus = 'active' | 'past_due' | 'cancelled' | 'expired';

export interface Subscription {
  id: Uuid;
  site_id: Uuid;
  site_name?: string;
  plan_id: Uuid;
  plan_name?: string;
  starts_at: IsoDateString;
  ends_at: IsoDateString;
  grace_days: number;
  status: SubscriptionStatus;
}

export interface SubscriptionInput {
  site_id: Uuid;
  plan_id: Uuid;
  starts_at: IsoDateString;
  ends_at: IsoDateString;
  grace_days: number;
  status: SubscriptionStatus;
}

export type InvoiceStatus = 'unpaid' | 'paid' | 'void' | 'overdue';

export interface Invoice {
  id: Uuid;
  invoice_number: string;
  site_id: Uuid;
  site_name?: string;
  plan_name?: string;
  amount: number;
  status: InvoiceStatus;
  issued_at: IsoDateString;
  due_at: IsoDateString;
  paid_at: IsoDateString | null;
  verified_by: string | null;
  note?: string | null;
  license?: LicenseDocument;
}

export interface InvoiceInput {
  site_id: Uuid;
  amount?: number;
  due_at: IsoDateString;
  note?: string;
}

export type LicenseStatus =
  | 'trial'
  | 'active'
  | 'grace_period'
  | 'revoked'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export interface LicensePayload {
  license_id: Uuid;
  site_id: Uuid;
  site_code: string;
  max_rooms: number;
  status: LicenseStatus;
  issued_at: IsoDateString;
  expires_at: IsoDateString;
  offline_grace_days: number;
  version: number;
}

export interface LicenseDocument {
  id: Uuid;
  site_id?: Uuid;
  site_code?: string;
  site_name?: string;
  payload: LicensePayload;
  signature: string;
  issued_at: IsoDateString;
  expires_at: IsoDateString;
  status: LicenseStatus;
}

export interface LicenseIssueInput {
  status?: LicenseStatus;
  expires_at?: IsoDateString;
}

export interface Overview {
  tenants_count: number;
  sites_count: number;
  active_sites: number;
  suspended_sites: number;
  mrr: number;
  unpaid_invoices_count: number;
  unpaid_invoices_amount: number;
  telemetry: TelemetryLog[];
  recent_audit_logs: AuditLog[];
}

export interface TelemetryLog {
  id: Uuid;
  site_id: Uuid;
  site_code: string;
  site_name: string;
  recorded_at: IsoDateString;
  active_rooms_count: number;
  daily_sessions_count: number;
  daily_revenue_summary: number;
  devices_online: number;
  server_online: boolean;
}

export interface AuditLog {
  id: Uuid;
  actor: string;
  site_code: string | null;
  action: string;
  metadata: Record<string, unknown>;
  created_at: IsoDateString;
}

/* ---------------------------------- Local --------------------------------- */

export type LicenseInfoStatus =
  | 'trial'
  | 'active'
  | 'grace_period'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export interface LicenseInfo {
  site_code: string;
  site_name: string;
  status: LicenseInfoStatus;
  max_rooms: number;
  issued_at: IsoDateString;
  expires_at: IsoDateString;
  offline_grace_days: number;
  offline_days_count: number;
  last_verified_online_at: IsoDateString | null;
  can_start_session: boolean;
  can_extend_session: boolean;
}

export type RoomStatus = 'available' | 'occupied' | 'maintenance';

export interface Room {
  id: Uuid;
  name: string;
  room_type_id: Uuid;
  room_type_name: string;
  hourly_rate: number;
  status: RoomStatus;
  is_tablet_locked: boolean;
  device_online: boolean;
  tablet_online: boolean;
  current_session_id: Uuid | null;
}

export interface RoomInput {
  name: string;
  room_type_id: Uuid;
  hourly_rate: number;
  status: RoomStatus;
}

export interface RoomType {
  id: Uuid;
  name: string;
  hourly_rate: number;
  description: string;
}

export interface RoomTypeInput {
  name: string;
  hourly_rate: number;
  description: string;
}

export type SessionStatus = 'active' | 'ended' | 'cancelled';

export interface KaraokeSession {
  id: Uuid;
  room_id: Uuid;
  room_name: string;
  cashier_id: Uuid;
  cashier_name: string;
  started_at: IsoDateString;
  scheduled_end_at: IsoDateString;
  actual_end_at: IsoDateString | null;
  status: SessionStatus;
  duration_minutes: number;
  paid_duration_minutes?: number;
  rate_per_hour: number;
  total_amount: number;
  is_prepaid: boolean;
  fnb_unpaid_amount?: number;
  extension_unpaid_amount?: number;
  unpaid_bill_amount?: number;
  preparation_seconds?: number;
  preparation_ends_at?: IsoDateString;
  playback_started_at?: IsoDateString | null;
  countdown_started_at?: IsoDateString;
}

export interface RoomSummary extends Room {
  session: KaraokeSession | null;
  remaining_seconds: number;
  queue_count: number;
}

export type DashboardPeriodPreset = 'today' | '7d' | '30d' | 'month' | 'custom';

export interface DashboardPeriod {
  preset: DashboardPeriodPreset;
  from: string;
  to: string;
}

export interface DashboardStats {
  active_sessions: number;
  available_rooms: number;
  occupied_rooms: number;
  maintenance_rooms: number;
  today_revenue: number;
  today_sessions: number;
  today_transactions: number;
  period_revenue?: number;
  period_sessions?: number;
  period_transactions?: number;
  total_sold_minutes?: number;
  total_sold_hours?: number;
}

export interface Dashboard {
  site: { name: string; site_code: string };
  period?: DashboardPeriod;
  rooms: RoomSummary[];
  license: LicenseInfo;
  stats: DashboardStats;
  server_time: IsoDateString;
}

export type DeviceType = 'room_client' | 'tablet';

export interface DeviceRow {
  room_id: Uuid;
  room_name: string;
  room_client_online: boolean;
  tablet_online: boolean;
  room_client_last_seen_at: IsoDateString | null;
  tablet_last_seen_at: IsoDateString | null;
}

export interface PairingCodeResponse {
  pairing_code: string;
  room_id: Uuid;
  room_name: string;
  expires_at: IsoDateString;
  expires_in?: number;
  tablet_url: string;
}

export interface PairDeviceInput {
  pairing_code: string;
  device_type: DeviceType;
}

export interface PairDeviceResponse {
  device_token: string;
  device_type: DeviceType;
  room_id: Uuid;
  room_name: string;
  site_name: string;
}

export type QueueItemStatus = 'queued' | 'playing' | 'played' | 'skipped' | 'removed';

export interface QueueItem {
  id: Uuid;
  session_id: Uuid;
  youtube_url: string;
  youtube_video_id: string;
  title: string;
  channel_title?: string;
  thumbnail_url: string;
  position: number;
  status: QueueItemStatus;
  added_at: IsoDateString;
  added_by: string;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'ended';

export interface PlaybackState {
  status: PlaybackStatus;
  current_item: QueueItem | null;
  position_seconds: number;
  volume: number;
  updated_at: IsoDateString;
  /** Null saat status playing tapi audio Room Client belum dikonfirmasi mulai. */
  confirmed_at?: IsoDateString | null;
  /** Durasi cache lagu saat ini (detik), null bila tidak diketahui. */
  duration_seconds?: number | null;
}

export type RoomCatalogSort = 'recent' | 'plays';

export interface RoomCatalogItem {
  video_id: string;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  duration_seconds: number | null;
  room_name: string | null;
  last_played_at: IsoDateString | null;
  play_count: number;
  codec: string;
}

export interface RoomCatalogMeta {
  page: number;
  per_page: number;
  total: number;
  has_more: boolean;
}

export interface RoomCatalogResponse {
  items: RoomCatalogItem[];
  meta: RoomCatalogMeta;
}

export interface RoomStateRoom {
  id: Uuid;
  name: string;
  room_type_name: string;
  hourly_rate: number;
}

export interface RoomState {
  room: RoomStateRoom;
  session: KaraokeSession | null;
  remaining_seconds: number;
  queue: QueueItem[];
  playback: PlaybackState;
  tablet_locked: boolean;
  license: LicenseInfo;
  branding?: Branding;
  active_fnb_orders_count?: number;
  pending_extension_request?: SessionExtensionRequest | null;
  latest_extension_request?: SessionExtensionRequest | null;
  session_bill?: SessionBill | null;
  server_time: IsoDateString;
}

export type FnbCategoryType = 'food' | 'drink';
export type FnbGroupType = FnbCategoryType;
export type FnbStockMode = 'tracked' | 'untracked';
export type FnbOrderStatus = 'pending' | 'processing' | 'delivered' | 'rejected';
export type ExtensionRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type SessionExtendMode = 'paid' | 'free';

export interface FnbItem {
  id: Uuid;
  category: FnbCategoryType;
  category_label?: string;
  category_id?: Uuid | null;
  category_name?: string;
  group_type?: FnbCategoryType;
  name: string;
  description: string;
  price: number;
  stock_mode: FnbStockMode;
  stock_quantity: number;
  is_available: boolean;
  is_active: boolean;
  can_order: boolean;
  is_out_of_stock: boolean;
  image_url: string;
  sort_order: number;
  created_at?: IsoDateString;
  updated_at?: IsoDateString;
}

export interface FnbItemInput {
  category: FnbCategoryType;
  name: string;
  description?: string;
  price: number;
  stock_mode: FnbStockMode;
  stock_quantity?: number;
  is_available?: boolean;
  is_active?: boolean;
  sort_order?: number;
}

export interface FnbOrderItem {
  id: Uuid;
  fnb_item_id: Uuid;
  item_name: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
  stock_mode: FnbStockMode;
}

export interface FnbOrder {
  id: Uuid;
  room_id: Uuid;
  room_name: string;
  session_id: Uuid;
  device_id: Uuid | null;
  status: FnbOrderStatus;
  subtotal_amount: number;
  is_settled: boolean;
  note: string;
  rejection_reason: string | null;
  ordered_at: IsoDateString;
  processed_at: IsoDateString | null;
  processed_by_name: string | null;
  delivered_at: IsoDateString | null;
  delivered_by_name: string | null;
  rejected_at: IsoDateString | null;
  rejected_by_name: string | null;
  items: FnbOrderItem[];
}

export interface FnbOrderCreateInput {
  items: Array<{ fnb_item_id: Uuid; quantity: number }>;
  note?: string;
}

export interface RoomFnbMenuResponse {
  can_order: boolean;
  cooldown_seconds: number;
  items: FnbItem[];
}

export interface SessionExtensionItem {
  id: Uuid;
  duration_minutes: number;
  amount: number;
  is_paid: boolean;
  created_at: IsoDateString;
}

export interface SessionBill {
  session_id: Uuid;
  initial_duration_minutes: number;
  initial_room_amount: number;
  paid_extension_minutes: number;
  paid_extension_amount: number;
  extensions: SessionExtensionItem[];
  room_total_amount: number;
  room_paid_upfront_amount: number;
  fnb_total_amount: number;
  fnb_unpaid_amount: number;
  extension_unpaid_amount: number;
  unpaid_total_amount: number;
  grand_total_amount: number;
  active_orders_count: number;
  orders: FnbOrder[];
}

export interface SessionExtensionRequest {
  id: Uuid;
  room_id: Uuid;
  room_name: string;
  session_id: Uuid;
  device_id: Uuid | null;
  duration_minutes: number;
  estimated_amount: number;
  status: ExtensionRequestStatus;
  note: string;
  rejection_reason: string | null;
  requested_at: IsoDateString;
  resolved_at: IsoDateString | null;
  resolved_by_name: string | null;
}

export interface SessionExtensionRequestInput {
  duration_minutes: number;
  note?: string;
}

export interface ApproveExtensionRequestInput {
  payment_method?: PaymentMethod;
  cash_received?: number;
  note?: string;
}

export interface ApproveExtensionRequestResponse {
  request: SessionExtensionRequest;
  session: KaraokeSession;
  transaction?: Transaction;
  receipt?: Receipt;
}

export interface NotificationsSummaryResponse {
  fnb_orders: FnbOrder[];
  extension_requests: SessionExtensionRequest[];
  server_time: IsoDateString;
}

export type WaitressCallStatus = 'pending' | 'resolved';

export interface WaitressCall {
  id: Uuid;
  room_id: Uuid;
  room_name: string;
  session_id: Uuid;
  device_id: Uuid | null;
  status: WaitressCallStatus;
  requested_at: IsoDateString;
  resolved_at: IsoDateString | null;
  resolved_by_user_id: Uuid | null;
  resolved_by_name: string | null;
  resolution: string | null;
}

export interface WaitressCallResponse extends WaitressCall {
  already_pending: boolean;
}

export interface WaitressCallEvent {
  action: 'called' | 'resolved' | (string & {});
  call: WaitressCall;
  room: { id: Uuid; name: string };
  server_time: IsoDateString;
}

export interface YouTubeSearchResult {
  video_id: string;
  title: string;
  channel_title: string;
  thumbnail_url: string;
  youtube_url: string;
}

export interface PlaybackSource {
  provider: string;
  stream_url: string;
  mime_type: string;
  expires_at: IsoDateString;
}

export interface EnqueueInput {
  youtube_url: string;
  title?: string;
  channel_title?: string;
}

export type PlaybackAction = 'play' | 'pause' | 'skip' | 'volume';

export interface PlaybackCommand {
  action: PlaybackAction;
  volume?: number;
  position_seconds?: number;
  video_id?: string;
}

export interface PlaybackReport {
  status: Exclude<PlaybackStatus, 'idle'>;
  position_seconds: number;
  video_id?: string;
}

export type PaymentMethod = 'cash' | 'qris_static' | 'transfer' | 'edc';

export interface SessionStartInput {
  room_id: Uuid;
  duration_minutes: number;
  payment_method: PaymentMethod;
  cash_received?: number;
  note?: string;
}

export interface SessionStartResponse {
  session: KaraokeSession;
  transaction: Transaction;
  receipt: Receipt;
  room: Room;
}

export interface SessionExtendInput {
  duration_minutes: number;
  mode?: SessionExtendMode;
  payment_method?: PaymentMethod;
  cash_received?: number;
  note?: string;
}

export interface SessionExtendResponse {
  session: KaraokeSession;
  transaction?: Transaction;
  receipt?: Receipt;
  mode?: SessionExtendMode;
  added_minutes?: number;
}

export interface SessionEndInput {
  payment_method?: PaymentMethod;
  amount?: number;
  cash_received?: number;
  note?: string;
}

export interface Transaction {
  id: Uuid;
  session_id: Uuid;
  room_id: Uuid;
  room_name: string;
  amount: number;
  payment_method: PaymentMethod;
  receipt_number: string;
  paid_at: IsoDateString;
  cashier_id: Uuid;
  cashier_name: string;
  cash_received: number | null;
  change: number | null;
  note: string;
  is_prepaid: boolean;
  billing_minutes: number | null;
  period_start_at: IsoDateString | null;
  period_end_at: IsoDateString | null;
}

export interface Receipt {
  site_name: string;
  receipt_number: string;
  room_name: string;
  cashier_name: string;
  started_at_label: string;
  ended_at_label: string;
  duration_label: string;
  rate_label: string;
  amount: number;
  amount_label: string;
  payment_method: PaymentMethod;
  payment_method_label: string;
  cash_received_label: string | null;
  change_label: string | null;
  note: string;
  printed_at_label: string;
  is_prepaid: boolean;
  billing_minutes: number | null;
  billing_label: string | null;
}

export interface SessionEndResponse {
  session: KaraokeSession;
  transaction?: Transaction;
  receipt?: Receipt;
}

export interface ReportRow {
  key: string;
  label: string;
  sessions: number;
  transactions: number;
  revenue: number;
}

export type ReportGroupBy = 'room' | 'cashier';

export interface ReportResponse {
  from: string;
  to: string;
  group_by: ReportGroupBy;
  rows: ReportRow[];
  totals: { sessions: number; transactions: number; revenue: number };
}

export interface LocalUserInput {
  name: string;
  email: string;
  password?: string;
  role: LocalRole;
  is_active: boolean;
}

export interface Branding {
  site_name: string;
  tagline: string;
  logo_url: string;
  primary_color: string;
  secondary_color: string;
  receipt_footer: string;
  updated_at?: IsoDateString;
}

export type BrandingInput = Omit<Branding, 'updated_at' | 'logo_url'> & { logo_url?: string };

/* -------------------------------- Realtime -------------------------------- */

export interface SessionWarningEvent {
  session_id: Uuid;
  remaining_seconds: number;
  message: string;
}

export interface SiteMonitoringEvent {
  room_id: Uuid;
  room_status: RoomStatus | (string & {});
  active_sessions: number;
  license: LicenseInfo;
}

export interface RoomStateEventPayload {
  channel: string;
  event: string;
  data: unknown;
}

/* ----------------------------- Cashier Shifts ----------------------------- */

export type CashierShiftStatus = 'open' | 'closed';

export interface CashierShiftUserBrief {
  id: Uuid;
  name: string;
  email: string;
  role: LocalRole;
}

export interface CashierShiftCashDrawer {
  opening_cash: number;
  cash_sales_total: number;
  expected_cash: number;
  actual_cash: number | null;
  cash_difference: number | null;
  has_discrepancy: boolean;
}

export interface CashierShiftNonCash {
  qris_static: number;
  transfer: number;
  edc: number;
  total: number;
}

export interface CashierShiftSummary {
  id: Uuid;
  user_id: Uuid;
  label: string;
  status: CashierShiftStatus;
  opening_note: string | null;
  closing_note: string | null;
  opened_at: IsoDateString;
  closed_at: IsoDateString | null;
  cashier: CashierShiftUserBrief | null;
  opened_by: CashierShiftUserBrief | null;
  closed_by: CashierShiftUserBrief | null;
  cash_drawer: CashierShiftCashDrawer;
  non_cash: CashierShiftNonCash;
  transaction_count: number;
  total_sales: number;
}

export interface OpenCashierShiftInput {
  user_id: Uuid;
  label?: string;
  opening_cash: number;
  opening_note?: string;
}

export interface CloseCashierShiftInput {
  actual_cash: number;
  closing_note?: string;
}
