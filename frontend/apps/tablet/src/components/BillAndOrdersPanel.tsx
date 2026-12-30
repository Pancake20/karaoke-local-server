import {
  EXTENSION_REQUEST_STATUS_LABELS,
  FNB_ORDER_STATUS_LABELS,
  formatIDR,
  formatTime,
  labelFor,
} from '@karaoke/shared';
import type { SessionBill, SessionExtensionRequest } from '@karaoke/shared';
import { Alert, Badge, Button, Card, EmptyState } from '@karaoke/ui';

export interface BillAndOrdersPanelProps {
  bill: SessionBill | null;
  latestExtensionRequest: SessionExtensionRequest | null;
  onOpenFnb: () => void;
  onOpenExtend: () => void;
  onRefresh: () => void;
  canControl: boolean;
}

function orderStatusTone(status: string): 'warning' | 'info' | 'success' | 'danger' | 'neutral' {
  if (status === 'pending') return 'warning';
  if (status === 'processing') return 'info';
  if (status === 'delivered') return 'success';
  if (status === 'rejected') return 'danger';
  return 'neutral';
}

function extStatusTone(status: string): 'warning' | 'success' | 'danger' | 'neutral' {
  if (status === 'pending') return 'warning';
  if (status === 'approved') return 'success';
  if (status === 'rejected') return 'danger';
  return 'neutral';
}

export function BillAndOrdersPanel({
  bill,
  latestExtensionRequest,
  onOpenFnb,
  onOpenExtend,
  onRefresh,
  canControl,
}: BillAndOrdersPanelProps) {
  return (
    <section className="kk-bill-panel" aria-label="Tagihan dan Pesanan">
      <div className="kk-catalog-toolbar">
        <div className="kk-catalog-toolbar-heading">
          <h2 className="kk-results-heading">Tagihan &amp; Pesanan</h2>
          <p className="kk-catalog-summary">
            Rincian sewa ruangan, status pesanan F&amp;B real-time, dan total sementara.
          </p>
        </div>
        <div className="kk-row">
          <Button size="sm" variant="secondary" className="kk-touch-btn" onClick={onRefresh}>
            Muat ulang
          </Button>
          <Button size="sm" variant="primary" className="kk-touch-btn" disabled={!canControl} onClick={onOpenFnb}>
            Pesan F&amp;B
          </Button>
        </div>
      </div>

      {latestExtensionRequest ? (
        <Alert
          tone={
            latestExtensionRequest.status === 'rejected'
              ? 'danger'
              : latestExtensionRequest.status === 'approved'
                ? 'success'
                : 'info'
          }
          title={`Request Tambah Waktu (+${latestExtensionRequest.duration_minutes} menit)`}
          actions={
            latestExtensionRequest.status === 'rejected' && canControl ? (
              <Button size="sm" variant="secondary" onClick={onOpenExtend}>
                Ajukan Lagi
              </Button>
            ) : undefined
          }
        >
          <div className="kk-row" style={{ gap: '0.45rem' }}>
            <Badge tone={extStatusTone(latestExtensionRequest.status)}>
              {labelFor(EXTENSION_REQUEST_STATUS_LABELS, latestExtensionRequest.status)}
            </Badge>
            <span>Estimasi {formatIDR(latestExtensionRequest.estimated_amount)}</span>
          </div>
          {latestExtensionRequest.rejection_reason ? (
            <p style={{ margin: '0.35rem 0 0' }}>Alasan: {latestExtensionRequest.rejection_reason}</p>
          ) : null}
        </Alert>
      ) : null}

      {!bill ? (
        <EmptyState
          title="Belum ada tagihan sesi"
          description="Rincian tagihan akan tampil saat sesi karaoke sedang berjalan."
        />
      ) : (
        <>
          <Card title="Rincian Sewa Ruangan">
            <div className="kk-bill-row">
              <span>Durasi awal ({bill.initial_duration_minutes} menit)</span>
              <strong>{formatIDR(bill.initial_room_amount)}</strong>
            </div>
            {bill.extensions.map((ext) => (
              <div key={ext.id} className="kk-bill-row">
                <span>
                  Perpanjangan +{ext.duration_minutes} menit{' '}
                  <Badge tone={ext.is_paid ? 'success' : 'warning'}>
                    {ext.is_paid ? 'Sudah dibayar' : 'Bayar saat checkout'}
                  </Badge>
                </span>
                <strong>{formatIDR(ext.amount)}</strong>
              </div>
            ))}
            <div className="kk-bill-total">
              <span>Subtotal Sewa Ruangan</span>
              <span>{formatIDR(bill.room_total_amount)}</span>
            </div>
          </Card>

          <Card title={`Pesanan F&B (${bill.orders.length})`}>
            {bill.orders.length === 0 ? (
              <EmptyState
                title="Belum ada pesanan F&B"
                description="Pesan makanan atau minuman dari Menu F&B. Tagihan akan digabung saat checkout."
              />
            ) : (
              <ul className="kk-notif-list">
                {bill.orders.map((order) => (
                  <li key={order.id} className="kk-notif-item">
                    <div className="kk-notif-item-head">
                      <div className="kk-notif-item-meta">
                        <Badge tone={orderStatusTone(order.status)}>
                          {labelFor(FNB_ORDER_STATUS_LABELS, order.status)}
                        </Badge>
                        <span className="kk-muted">{formatTime(order.ordered_at)}</span>
                      </div>
                      <strong>
                        {order.status === 'rejected' ? 'Rp 0' : formatIDR(order.subtotal_amount)}
                      </strong>
                    </div>
                    <ul className="kk-notif-item-lines">
                      {order.items.map((item) => (
                        <li key={item.id}>
                          {item.quantity}x {item.item_name} ({formatIDR(item.subtotal)})
                        </li>
                      ))}
                    </ul>
                    {order.note ? <p className="kk-hint" style={{ margin: 0 }}>Catatan: {order.note}</p> : null}
                    {order.status === 'rejected' && order.rejection_reason ? (
                      <Alert tone="danger">Ditolak: {order.rejection_reason}</Alert>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Ringkasan Total Sementara">
            <div className="kk-bill-row">
              <span>Sewa ruangan</span>
              <span>{formatIDR(bill.room_total_amount)}</span>
            </div>
            <div className="kk-bill-row">
              <span>Pesanan F&amp;B aktif</span>
              <span>{formatIDR(bill.fnb_total_amount)}</span>
            </div>
            <div className="kk-bill-row">
              <span>Sudah dibayar di muka</span>
              <span>{formatIDR(bill.room_paid_upfront_amount)}</span>
            </div>
            <div className="kk-bill-row">
              <span>Open bill (bayar saat checkout)</span>
              <strong>{formatIDR(bill.unpaid_total_amount)}</strong>
            </div>
            <div className="kk-bill-total" data-testid="bill-grand-total">
              <span>Total Sementara</span>
              <span>{formatIDR(bill.grand_total_amount)}</span>
            </div>
          </Card>
        </>
      )}
    </section>
  );
}
