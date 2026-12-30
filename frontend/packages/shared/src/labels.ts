import type {
  DashboardPeriodPreset,
  ExtensionRequestStatus,
  FnbGroupType,
  FnbOrderStatus,
  FnbStockMode,
  InvoiceStatus,
  LicenseInfoStatus,
  LicenseStatus,
  LocalRole,
  PaymentMethod,
  PlaybackStatus,
  QueueItemStatus,
  RoomStatus,
  SessionStatus,
  SiteStatus,
  SubscriptionStatus,
  TenantStatus,
} from './types';

export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  active: 'Aktif',
  suspended: 'Ditangguhkan',
  cancelled: 'Dibatalkan',
};

export const SITE_STATUS_LABELS: Record<SiteStatus, string> = {
  active: 'Aktif',
  suspended: 'Ditangguhkan',
  cancelled: 'Dibatalkan',
};

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  active: 'Aktif',
  past_due: 'Lewat jatuh tempo',
  cancelled: 'Dibatalkan',
  expired: 'Kedaluwarsa',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  unpaid: 'Belum dibayar',
  paid: 'Lunas',
  void: 'Dibatalkan',
  overdue: 'Terlambat',
};

export const LICENSE_STATUS_LABELS: Record<LicenseStatus, string> = {
  trial: 'Masa uji',
  active: 'Aktif',
  grace_period: 'Masa tenggang',
  revoked: 'Dicabut',
  expired: 'Kedaluwarsa',
  suspended: 'Ditangguhkan',
  cancelled: 'Dibatalkan',
};

export const LICENSE_INFO_STATUS_LABELS: Record<LicenseInfoStatus, string> = {
  trial: 'Masa uji',
  active: 'Aktif',
  grace_period: 'Masa tenggang',
  expired: 'Kedaluwarsa',
  suspended: 'Ditangguhkan',
  cancelled: 'Dibatalkan',
};

export const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  available: 'Tersedia',
  occupied: 'Terisi',
  maintenance: 'Perawatan',
};

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  active: 'Berjalan',
  ended: 'Selesai',
  cancelled: 'Dibatalkan',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Tunai',
  qris_static: 'QRIS Statis',
  transfer: 'Transfer',
  edc: 'EDC',
};

export const PLAYBACK_STATUS_LABELS: Record<PlaybackStatus, string> = {
  idle: 'Menunggu',
  playing: 'Diputar',
  paused: 'Dijeda',
  ended: 'Selesai',
};

export const PLAYBACK_PREPARING_LABEL = 'Menyiapkan lagu…';

export const QUEUE_STATUS_LABELS: Record<QueueItemStatus, string> = {
  queued: 'Antre',
  playing: 'Diputar',
  played: 'Selesai',
  skipped: 'Dilewati',
  removed: 'Dihapus',
};

export const LOCAL_ROLE_LABELS: Record<LocalRole, string> = {
  owner: 'Owner / Manajer',
  cashier: 'Kasir / Operator',
};

export const DEVICE_TYPE_LABELS = {
  room_client: 'Room Client',
  tablet: 'Tablet',
} as const;

export const FNB_GROUP_LABELS: Record<FnbGroupType, string> = {
  drink: 'Minuman',
  food: 'Makanan',
};

export const FNB_STOCK_MODE_LABELS: Record<FnbStockMode, string> = {
  tracked: 'Stok Terukur',
  untracked: 'Tersedia / Habis',
};

export const FNB_ORDER_STATUS_LABELS: Record<FnbOrderStatus, string> = {
  pending: 'Menunggu',
  processing: 'Diproses',
  delivered: 'Diantar',
  rejected: 'Ditolak',
};

export const EXTENSION_REQUEST_STATUS_LABELS: Record<ExtensionRequestStatus, string> = {
  pending: 'Menunggu konfirmasi kasir',
  approved: 'Disetujui',
  rejected: 'Ditolak',
  cancelled: 'Dibatalkan',
};

export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriodPreset, string> = {
  today: 'Hari Ini',
  '7d': '7 Hari Terakhir',
  '30d': '30 Hari Terakhir',
  month: 'Bulan Ini',
  custom: 'Rentang Tanggal',
};

export function labelFor<T extends string>(labels: Record<T, string>, value: string): string {
  return (labels as Record<string, string>)[value] ?? value;
}
