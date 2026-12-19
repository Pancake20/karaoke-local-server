import type { ReactNode } from 'react';
import type { Receipt } from '@karaoke/shared';
import { Button, Modal } from '@karaoke/ui';

export interface ReceiptModalProps {
  receipt: Receipt;
  onClose: () => void;
}

function ReceiptRow({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="kk-receipt-row">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

export function ReceiptModal({ receipt, onClose }: ReceiptModalProps) {
  const title = receipt.is_prepaid ? 'Struk Pembayaran di Muka' : 'Struk Pembayaran';
  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" className="kk-no-print" onClick={() => window.print()}>
            Cetak Struk
          </Button>
          <Button className="kk-no-print" onClick={onClose}>
            Tutup
          </Button>
        </>
      }
    >
      <div className="kk-receipt" data-testid="receipt">
        <div className="kk-receipt-header">
          <div className="kk-receipt-site">{receipt.site_name}</div>
          <div>{title}</div>
        </div>
        <hr />
        <ReceiptRow label="No. Struk" value={receipt.receipt_number} />
        {receipt.billing_label ? <ReceiptRow label="Jenis" value={receipt.billing_label} /> : null}
        <ReceiptRow label="Ruang" value={receipt.room_name} />
        <ReceiptRow label="Kasir" value={receipt.cashier_name} />
        <ReceiptRow label={receipt.is_prepaid ? 'Periode Mulai' : 'Mulai'} value={receipt.started_at_label} />
        <ReceiptRow label={receipt.is_prepaid ? 'Periode Selesai' : 'Selesai'} value={receipt.ended_at_label} />
        <ReceiptRow label="Durasi" value={receipt.duration_label} />
        <ReceiptRow label="Tarif" value={receipt.rate_label} />
        <hr />
        <div className="kk-receipt-row kk-receipt-total">
          <span>Total Bayar</span>
          <span>{receipt.amount_label}</span>
        </div>
        <ReceiptRow label="Metode" value={receipt.payment_method_label} />
        {receipt.payment_method === 'cash' ? (
          <>
            <ReceiptRow label="Tunai" value={receipt.cash_received_label} />
            <ReceiptRow label="Kembalian" value={receipt.change_label} />
          </>
        ) : null}
        {receipt.note ? <ReceiptRow label="Catatan" value={receipt.note} /> : null}
        <hr />
        <div className="kk-receipt-footer">
          <div>Terima kasih telah berkaraoke!</div>
          <div>Dicetak: {receipt.printed_at_label}</div>
        </div>
      </div>
    </Modal>
  );
}
