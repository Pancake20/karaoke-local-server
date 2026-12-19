<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Struk {{ $receipt['receipt_number'] }}</title>
    <style>
        @page { size: {{ $paperWidth }} auto; margin: 0; }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            padding: 8px;
            width: {{ $paperWidth }};
            font-family: "Courier New", ui-monospace, monospace;
            font-size: 12px;
            line-height: 1.35;
            color: #000;
            background: #fff;
        }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        .row { display: flex; justify-content: space-between; gap: 8px; }
        .row span:last-child { text-align: right; }
        hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
        .site-name { font-size: 14px; font-weight: 700; margin-bottom: 2px; }
        .total { font-size: 14px; font-weight: 700; }
        .muted { font-size: 11px; }
        @media print {
            body { width: auto; padding: 0 4px; }
        }
    </style>
</head>
<body>
    <div class="center">
        <div class="site-name">{{ $receipt['site_name'] }}</div>
        <div>{{ ($receipt['is_prepaid'] ?? false) ? 'Struk Pembayaran di Muka' : 'Struk Pembayaran' }}</div>
        <div class="muted">{{ $receipt['receipt_number'] }}</div>
    </div>

    <hr>

    <div class="row"><span>Waktu Cetak</span><span>{{ $receipt['printed_at_label'] }}</span></div>
    <div class="row"><span>Kasir</span><span>{{ $receipt['cashier_name'] }}</span></div>

    <hr>

    <div class="row"><span>Ruangan</span><span>{{ $receipt['room_name'] }}</span></div>
    <div class="row"><span>Mulai</span><span>{{ $receipt['started_at_label'] }}</span></div>
    <div class="row"><span>Selesai</span><span>{{ $receipt['ended_at_label'] }}</span></div>
    <div class="row"><span>Durasi</span><span>{{ $receipt['duration_label'] }}</span></div>
    <div class="row"><span>Tarif</span><span>{{ $receipt['rate_label'] }}</span></div>
    @if (! empty($receipt['billing_label']))
        <div class="row"><span>Jenis</span><span>{{ $receipt['billing_label'] }}</span></div>
    @endif

    <hr>

    <div class="row total"><span>TOTAL</span><span>{{ $receipt['amount_label'] }}</span></div>
    <div class="row"><span>Metode</span><span>{{ $receipt['payment_method_label'] }}</span></div>
    @if ($receipt['cash_received_label'] !== null)
        <div class="row"><span>Tunai Diterima</span><span>{{ $receipt['cash_received_label'] }}</span></div>
        <div class="row"><span>Kembalian</span><span>{{ $receipt['change_label'] }}</span></div>
    @endif
    @if ($receipt['note'] !== '')
        <div class="row"><span>Catatan</span><span>{{ $receipt['note'] }}</span></div>
    @endif

    <hr>

    <div class="center muted">Terima kasih telah berkaraoke.</div>
    <div class="center muted">Simpan struk ini sebagai bukti pembayaran.</div>

    <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 100); });</script>
</body>
</html>
