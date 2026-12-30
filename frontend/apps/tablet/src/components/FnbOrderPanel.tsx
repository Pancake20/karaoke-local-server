import { useCallback, useEffect, useState } from 'react';
import { ApiError, errorMessage } from '@karaoke/api-client';
import { FNB_GROUP_LABELS, formatIDR, labelFor } from '@karaoke/shared';
import type { FnbCategoryType, FnbItem, RoomFnbMenuResponse } from '@karaoke/shared';
import { Alert, Badge, Button, EmptyState, LoadingState, TextInput, alertError, alertSuccess } from '@karaoke/ui';
import { api } from '../api';

export interface FnbOrderPanelProps {
  canOrder: boolean;
  onAuthFailure: (caught: unknown) => boolean;
  onOrderCreated: () => void;
}

export function FnbOrderPanel({ canOrder, onAuthFailure, onOrderCreated }: FnbOrderPanelProps) {
  const [menu, setMenu] = useState<RoomFnbMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | FnbCategoryType>('all');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const loadMenu = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.getRoomFnbMenu();
      setMenu(response);
    } catch (caught) {
      if (!onAuthFailure(caught)) setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [onAuthFailure]);

  useEffect(() => {
    void loadMenu();
  }, [loadMenu]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const items = menu?.items ?? [];

  const filteredItems = items.filter((item) => {
    const itemCategory = item.category ?? item.group_type;
    return categoryFilter === 'all' || itemCategory === categoryFilter;
  });

  const adjustCart = (item: FnbItem, delta: number) => {
    if (!item.can_order || !canOrder) return;
    setCart((prev) => {
      const current = prev[item.id] ?? 0;
      const maxAllowed = item.stock_mode === 'tracked' ? item.stock_quantity : 50;
      const next = Math.max(0, Math.min(maxAllowed, current + delta));
      if (next === 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: next };
    });
  };

  const cartLines = Object.entries(cart)
    .map(([id, qty]) => {
      const item = items.find((i) => i.id === id);
      return item ? { item, qty } : null;
    })
    .filter((entry): entry is { item: FnbItem; qty: number } => entry !== null);

  const cartItemCount = cartLines.reduce((sum, line) => sum + line.qty, 0);
  const cartTotal = cartLines.reduce((sum, line) => sum + line.item.price * line.qty, 0);

  const handleSubmitOrder = async () => {
    if (!canOrder || cartLines.length === 0 || submitting || cooldownSeconds > 0) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await api.createRoomFnbOrder({
        items: cartLines.map((line) => ({ fnb_item_id: line.item.id, quantity: line.qty })),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setCart({});
      setNote('');
      setCooldownSeconds(menu?.cooldown_seconds ?? 5);
      void alertSuccess('Pesanan F&B terkirim ke kasir. Pembayaran digabung ke tagihan sesi.');
      onOrderCreated();
      void loadMenu();
    } catch (caught) {
      if (!onAuthFailure(caught)) {
        if (caught instanceof ApiError && caught.status === 429 && caught.retryAfter) {
          setCooldownSeconds(caught.retryAfter);
        }
        const msg = errorMessage(caught);
        setSubmitError(msg);
        void alertError(msg);
        void loadMenu();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="kk-tablet-section" aria-label="Menu F&B">
      <div className="kk-catalog-toolbar">
        <div className="kk-catalog-toolbar-heading">
          <h2 className="kk-results-heading">Menu Makanan &amp; Minuman</h2>
          <p className="kk-catalog-summary">
            Pembayaran F&amp;B otomatis digabung ke tagihan ruangan saat checkout.
          </p>
        </div>
        <Button size="sm" variant="secondary" className="kk-touch-btn" onClick={() => void loadMenu()}>
          Muat ulang
        </Button>
      </div>

      <div className="kk-row" role="tablist" aria-label="Filter kategori F&B" style={{ flexWrap: 'wrap' }}>
        {(['all', 'food', 'drink'] as const).map((cat) => (
          <Button
            key={cat}
            size="sm"
            role="tab"
            aria-selected={categoryFilter === cat}
            variant={categoryFilter === cat ? 'primary' : 'secondary'}
            className="kk-touch-btn"
            onClick={() => setCategoryFilter(cat)}
          >
            {cat === 'all' ? 'Semua' : labelFor(FNB_GROUP_LABELS, cat)}
          </Button>
        ))}
      </div>

      {loading && !menu ? <LoadingState label="Memuat menu F&B…" /> : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat menu F&B"
          actions={
            <Button size="sm" variant="secondary" onClick={() => void loadMenu()}>
              Coba lagi
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {!loading && !error && filteredItems.length === 0 ? (
        <EmptyState
          title="Belum ada menu F&B"
          description="Menu makanan dan minuman belum tersedia untuk kategori ini."
        />
      ) : null}

      {filteredItems.length > 0 ? (
        <ul className="kk-fnb-grid" aria-label="Daftar menu F&B">
          {filteredItems.map((item) => {
            const qty = cart[item.id] ?? 0;
            const outOfStock = item.is_out_of_stock || !item.can_order;
            const maxReached = item.stock_mode === 'tracked' && qty >= item.stock_quantity;

            return (
              <li key={item.id} className={`kk-fnb-card${outOfStock ? ' kk-fnb-card-disabled' : ''}`}>
                {item.image_url ? (
                  <img
                    className="kk-fnb-card-img"
                    src={item.image_url}
                    alt={item.name}
                    width={240}
                    height={120}
                    loading="lazy"
                    decoding="async"
                  />
                ) : null}
                <div className="kk-fnb-card-body">
                  <div className="kk-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <h3 className="kk-fnb-card-title">{item.name}</h3>
                    {outOfStock ? (
                      <Badge tone="danger">Habis</Badge>
                    ) : item.stock_mode === 'tracked' ? (
                      <Badge tone="neutral">Stok {item.stock_quantity}</Badge>
                    ) : null}
                  </div>
                  {item.description ? <p className="kk-catalog-channel">{item.description}</p> : null}
                  <p className="kk-fnb-card-price">{formatIDR(item.price)}</p>
                  <div className="kk-catalog-foot">
                    {outOfStock ? (
                      <Button size="sm" variant="secondary" className="kk-touch-btn" disabled>
                        Habis
                      </Button>
                    ) : qty > 0 ? (
                      <div className="kk-row">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="kk-touch-btn"
                          aria-label={`Kurangi ${item.name}`}
                          disabled={!canOrder}
                          onClick={() => adjustCart(item, -1)}
                        >
                          -
                        </Button>
                        <strong style={{ minWidth: '1.5rem', textAlign: 'center' }}>{qty}</strong>
                        <Button
                          size="sm"
                          variant="primary"
                          className="kk-touch-btn"
                          aria-label={`Tambah ${item.name}`}
                          disabled={!canOrder || maxReached}
                          onClick={() => adjustCart(item, 1)}
                        >
                          +
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        className="kk-touch-btn"
                        disabled={!canOrder}
                        onClick={() => adjustCart(item, 1)}
                      >
                        Tambah
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {cartItemCount > 0 ? (
        <div className="kk-fnb-cart-bar" role="region" aria-label="Keranjang pesanan F&B">
          {submitError ? (
            <Alert tone="danger" title="Pesanan gagal dikirim">
              {submitError}
            </Alert>
          ) : null}
          <div className="kk-row" style={{ justifyContent: 'space-between', marginBottom: '0.5rem' }}>
            <div>
              <strong>
                {cartItemCount} item · {formatIDR(cartTotal)}
              </strong>
              <p className="kk-hint" style={{ margin: 0 }}>
                {cartLines.map((line) => `${line.qty}x ${line.item.name}`).join(', ')}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setCart({})}>
              Kosongkan
            </Button>
          </div>
          <div className="kk-row" style={{ alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 220px' }}>
              <TextInput
                label="Catatan pesanan (opsional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Contoh: Es batu dipisah, kurang pedas"
              />
            </div>
            <Button
              variant="primary"
              className="kk-touch-btn"
              loading={submitting}
              disabled={!canOrder || submitting || cooldownSeconds > 0}
              onClick={() => void handleSubmitOrder()}
            >
              {cooldownSeconds > 0 ? `Tunggu ${cooldownSeconds} dtk` : 'Pesan Sekarang'}
            </Button>
          </div>
        </div>
      ) : cooldownSeconds > 0 ? (
        <p className="kk-hint" role="status">
          Pesanan berikutnya dapat dikirim dalam {cooldownSeconds} detik.
        </p>
      ) : null}
    </section>
  );
}
