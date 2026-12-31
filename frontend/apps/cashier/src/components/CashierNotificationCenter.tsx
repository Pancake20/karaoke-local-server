import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, broadcastingAuthUrl, createRealtime, errorMessage } from '@karaoke/api-client';
import type { RealtimeStatus } from '@karaoke/api-client';
import {
  FNB_ORDER_STATUS_LABELS,
  formatIDR,
  formatTime,
  labelFor,
} from '@karaoke/shared';
import type { FnbOrder, LocalRole, SessionExtensionRequest } from '@karaoke/shared';
import {
  Badge,
  BellIcon,
  Button,
  ClockIcon,
  VolumeIcon,
  VolumeMuteIcon,
  alertError,
  alertSuccess,
  promptInput,
  useInterval,
  useToast,
} from '@karaoke/ui';
import { api, env } from '../api';
import {
  playExtensionRequestSound,
  playFnbOrderSound,
  playReminderSound,
  readReminderEnabled,
  readSoundEnabled,
  unlockNotificationSound,
  writeReminderEnabled,
  writeSoundEnabled,
} from '../notificationSound';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asFnbOrder(value: unknown): FnbOrder | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.room_name !== 'string') return null;
  if (typeof value.status !== 'string' || !Array.isArray(value.items)) return null;
  return value as unknown as FnbOrder;
}

function asExtensionRequest(value: unknown): SessionExtensionRequest | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.room_name !== 'string') return null;
  if (typeof value.status !== 'string' || typeof value.duration_minutes !== 'number') return null;
  return value as unknown as SessionExtensionRequest;
}

export function CashierNotificationCenter({ role }: { role: LocalRole }) {
  const { notify } = useToast();
  const [fnbOrders, setFnbOrders] = useState<FnbOrder[]>([]);
  const [extRequests, setExtRequests] = useState<SessionExtensionRequest[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(readSoundEnabled);
  const [reminderEnabled, setReminderEnabled] = useState(readReminderEnabled);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('stopped');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 900px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const dropdownWrapRef = useRef<HTMLDivElement | null>(null);
  const knownFnbIds = useRef<Set<string>>(new Set());
  const knownExtIds = useRef<Set<string>>(new Set());
  const initialized = useRef(false);
  const prevStatusRef = useRef<RealtimeStatus>('stopped');
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const commitSummary = useCallback(
    (orders: FnbOrder[], requests: SessionExtensionRequest[]) => {
      const activeOrders = orders.filter((o) => o.status === 'pending' || o.status === 'processing');
      const pendingRequests = requests.filter((r) => r.status === 'pending');

      const newOrders = activeOrders.filter((o) => o.status === 'pending' && !knownFnbIds.current.has(o.id));
      const newRequests = pendingRequests.filter((r) => !knownExtIds.current.has(r.id));

      knownFnbIds.current = new Set(activeOrders.map((o) => o.id));
      knownExtIds.current = new Set(pendingRequests.map((r) => r.id));

      setFnbOrders(activeOrders);
      setExtRequests(pendingRequests);

      if (!initialized.current) {
        initialized.current = true;
        const totalPending =
          activeOrders.filter((o) => o.status === 'pending').length + pendingRequests.length;
        if (totalPending > 0 && soundEnabledRef.current) {
          playReminderSound();
        }
        return;
      }

      if (newOrders.length > 0) {
        if (soundEnabledRef.current) playFnbOrderSound();
        for (const order of newOrders) {
          notify(`Pesanan F&B baru dari ${order.room_name} (${formatIDR(order.subtotal_amount)}).`, 'info');
        }
      }

      if (newRequests.length > 0) {
        if (soundEnabledRef.current) playExtensionRequestSound();
        for (const req of newRequests) {
          notify(`Request Tambah Waktu +${req.duration_minutes} menit dari ${req.room_name}.`, 'info');
        }
      }
    },
    [notify],
  );

  const refreshSummary = useCallback(async () => {
    try {
      const summary = await api.getNotificationsSummary();
      if (!summary) return;
      commitSummary(summary.fnb_orders ?? [], summary.extension_requests ?? []);
    } catch {
      // Silent retry on next reconnect or fallback tick.
    }
  }, [commitSummary]);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  // Browser autoplay unlock on first user interaction.
  useEffect(() => {
    const handleGesture = () => unlockNotificationSound();
    window.addEventListener('pointerdown', handleGesture, { passive: true });
    window.addEventListener('keydown', handleGesture);
    return () => {
      window.removeEventListener('pointerdown', handleGesture);
      window.removeEventListener('keydown', handleGesture);
    };
  }, []);

  // Close dropdown on outside click or Escape key (unless a SweetAlert2 dialog is open).
  useEffect(() => {
    if (!panelOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (dropdownWrapRef.current?.contains(target)) return;
      if (target.closest('.swal2-container')) return;
      setPanelOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.swal2-container')) return;
      setPanelOpen(false);
      dropdownWrapRef.current?.querySelector<HTMLButtonElement>('.kk-notif-toggle')?.focus();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [panelOpen]);

  // Subscribe to Laravel Reverb private-site.notifications channel (no heavy polling).
  useEffect(() => {
    const token = api.getToken();
    if (!token) return;
    const client = createRealtime({
      wsUrl: env.localWsUrl,
      appKey: env.reverbAppKey,
      authUrl: broadcastingAuthUrl(env.localApiUrl),
      token,
      channels: ['site.notifications'],
      onStatus: (nextStatus) => {
        const prev = prevStatusRef.current;
        prevStatusRef.current = nextStatus;
        setRealtimeStatus(nextStatus);
        // Fetch pending list whenever WebSocket connects/reconnects so nothing is missed.
        if (nextStatus === 'connected' && prev !== 'connected') {
          void refreshSummary();
        }
      },
      onEvent: (event) => {
        if (event.event === 'fnb.order.changed' && isRecord(event.data)) {
          const order = asFnbOrder(event.data.order);
          if (!order) return;
          setFnbOrders((current) => {
            const exists = current.some((o) => o.id === order.id);
            const active = order.status === 'pending' || order.status === 'processing';
            const next = active
              ? exists
                ? current.map((o) => (o.id === order.id ? order : o))
                : [order, ...current]
              : current.filter((o) => o.id !== order.id);

            if (active && order.status === 'pending' && !knownFnbIds.current.has(order.id)) {
              knownFnbIds.current.add(order.id);
              if (soundEnabledRef.current) playFnbOrderSound();
              notify(`Pesanan F&B baru dari ${order.room_name} (${formatIDR(order.subtotal_amount)}).`, 'info');
            }
            if (!active) knownFnbIds.current.delete(order.id);
            return next;
          });
          return;
        }
        if (event.event === 'extension.request.changed' && isRecord(event.data)) {
          const req = asExtensionRequest(event.data.request);
          if (!req) return;
          setExtRequests((current) => {
            const exists = current.some((r) => r.id === req.id);
            const isPending = req.status === 'pending';
            const next = isPending
              ? exists
                ? current.map((r) => (r.id === req.id ? req : r))
                : [req, ...current]
              : current.filter((r) => r.id !== req.id);

            if (isPending && !knownExtIds.current.has(req.id)) {
              knownExtIds.current.add(req.id);
              if (soundEnabledRef.current) playExtensionRequestSound();
              notify(`Request Tambah Waktu +${req.duration_minutes} menit dari ${req.room_name}.`, 'info');
            }
            if (!isPending) knownExtIds.current.delete(req.id);
            return next;
          });
        }
      },
    });
    client.start();
    return () => client.stop();
  }, [notify, refreshSummary]);

  // Light fallback only when WebSocket is disconnected/polling (never heavy polling when connected).
  useInterval(() => void refreshSummary(), realtimeStatus === 'polling' ? 15000 : null);

  const pendingFnbCount = fnbOrders.filter((o) => o.status === 'pending').length;
  const pendingExtCount = extRequests.length;
  const pendingCount = pendingFnbCount + pendingExtCount;
  const activeCount = fnbOrders.length + extRequests.length;

  // Periodic reminder sound while there are still unconfirmed/waiting items.
  useInterval(
    () => {
      if (soundEnabled && reminderEnabled && pendingCount > 0) {
        playReminderSound();
      }
    },
    soundEnabled && reminderEnabled && pendingCount > 0 ? 30000 : null,
  );

  const toggleSound = () => {
    unlockNotificationSound();
    setSoundEnabled((prev) => {
      const next = !prev;
      writeSoundEnabled(next);
      if (next) playReminderSound();
      return next;
    });
  };

  const toggleReminder = () => {
    setReminderEnabled((prev) => {
      const next = !prev;
      writeReminderEnabled(next);
      return next;
    });
  };

  const handleProcessFnb = async (order: FnbOrder) => {
    setBusyId(order.id);
    try {
      const updated = await api.processFnbOrder(order.id);
      setFnbOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      void alertSuccess(`Pesanan F&B ${order.room_name} sedang diproses.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void refreshSummary();
      }
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeliverFnb = async (order: FnbOrder) => {
    setBusyId(order.id);
    try {
      await api.deliverFnbOrder(order.id);
      knownFnbIds.current.delete(order.id);
      setFnbOrders((prev) => prev.filter((o) => o.id !== order.id));
      void alertSuccess(`Pesanan F&B ${order.room_name} selesai diantar.`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void refreshSummary();
      }
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveExtension = async (req: SessionExtensionRequest) => {
    setBusyId(req.id);
    try {
      await api.approveExtensionRequest(req.id);
      knownExtIds.current.delete(req.id);
      setExtRequests((prev) => prev.filter((r) => r.id !== req.id));
      void alertSuccess(
        `Tambah waktu +${req.duration_minutes} menit untuk ${req.room_name} disetujui (masuk tagihan sesi).`,
      );
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void refreshSummary();
      }
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectFnb = async (order: FnbOrder) => {
    const reason = await promptInput({
      title: `Tolak pesanan F&B ${order.room_name}?`,
      text: 'Stok item terukur akan dikembalikan otomatis.',
      inputLabel: 'Alasan penolakan',
      placeholder: 'Contoh: Bahan sedang kosong',
      confirmLabel: 'Tolak Pesanan',
      danger: true,
      minLength: 2,
      requiredMessage: 'Alasan penolakan wajib diisi minimal 2 karakter.',
    });
    if (!reason) return;

    setBusyId(order.id);
    try {
      await api.rejectFnbOrder(order.id, reason);
      knownFnbIds.current.delete(order.id);
      setFnbOrders((prev) => prev.filter((o) => o.id !== order.id));
      void alertSuccess('Pesanan F&B ditolak dan stok dikembalikan.');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void refreshSummary();
      }
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectExtension = async (req: SessionExtensionRequest) => {
    const reason = await promptInput({
      title: `Tolak tambah waktu ${req.room_name}?`,
      text: `Permintaan +${req.duration_minutes} menit akan ditolak.`,
      inputLabel: 'Alasan penolakan',
      placeholder: 'Contoh: Sudah ada reservasi berikutnya',
      confirmLabel: 'Tolak Request',
      danger: true,
      minLength: 2,
      requiredMessage: 'Alasan penolakan wajib diisi minimal 2 karakter.',
    });
    if (!reason) return;

    setBusyId(req.id);
    try {
      await api.rejectExtensionRequest(req.id, reason);
      knownExtIds.current.delete(req.id);
      setExtRequests((prev) => prev.filter((r) => r.id !== req.id));
      void alertSuccess('Request tambah waktu ditolak.');
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        void refreshSummary();
      }
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  // Both cashier and owner use the Notification Center.
  if (role !== 'cashier' && role !== 'owner') return null;

  const soundAndReminderControls = (
    <>
      <Button
        size="sm"
        variant={soundEnabled ? 'secondary' : 'ghost'}
        className="kk-cashier-topbar-icon-btn"
        onClick={toggleSound}
        aria-pressed={soundEnabled}
        aria-label={soundEnabled ? 'Suara Aktif' : 'Suara Bisu'}
        title={soundEnabled ? 'Suara notifikasi aktif. Klik untuk membisukan.' : 'Suara notifikasi bisu. Klik untuk mengaktifkan.'}
      >
        {soundEnabled ? <VolumeIcon /> : <VolumeMuteIcon />}
      </Button>

      <Button
        size="sm"
        variant={reminderEnabled ? 'secondary' : 'ghost'}
        className="kk-cashier-topbar-icon-btn"
        onClick={toggleReminder}
        aria-pressed={reminderEnabled}
        disabled={!soundEnabled}
        aria-label={reminderEnabled && soundEnabled ? 'Pengingat: Aktif' : 'Pengingat: Mati'}
        title="Putar pengingat bunyi berkala setiap 30 detik selama ada pesanan atau request menunggu."
      >
        <ClockIcon />
      </Button>
    </>
  );

  const notificationDropdown = (
    <div className="kk-notif-dropdown-wrap" ref={dropdownWrapRef}>
      <Button
        size="sm"
        variant={pendingCount > 0 ? 'primary' : 'secondary'}
        className="kk-notif-toggle kk-cashier-topbar-icon-btn"
        onClick={() => {
          unlockNotificationSound();
          setPanelOpen((open) => !open);
        }}
        aria-haspopup="true"
        aria-expanded={panelOpen}
        aria-controls="kk-notif-dropdown-panel"
        aria-label={`Pusat Notifikasi (${activeCount} aktif)`}
        title={`Pusat Notifikasi (${activeCount} aktif)`}
      >
        <BellIcon />
        {activeCount > 0 ? (
          <span className="kk-notif-red-badge" data-testid="notif-badge">
            {activeCount}
          </span>
        ) : null}
      </Button>

      {panelOpen ? (
        <section
          id="kk-notif-dropdown-panel"
          className="kk-notif-dropdown"
          aria-label="Pusat Notifikasi Kasir"
          data-testid="notif-dropdown"
        >
          <div className="kk-notif-dropdown-head">
            <div className="kk-row">
              <h2 className="kk-section-title" style={{ margin: 0 }}>
                Pusat Notifikasi
              </h2>
              {pendingCount > 0 ? <Badge tone="danger">{pendingCount} Menunggu</Badge> : null}
            </div>
            <div className="kk-row">
              <Button size="sm" variant="secondary" onClick={() => void refreshSummary()}>
                Muat ulang
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPanelOpen(false)}>
                Tutup
              </Button>
            </div>
          </div>

          {activeCount === 0 ? (
            <p className="kk-muted" style={{ margin: 0 }}>
              Tidak ada pesanan F&amp;B aktif atau permintaan tambah waktu saat ini.
            </p>
          ) : (
            <ul className="kk-notif-list">
              {extRequests.map((req) => (
                <li key={`ext-${req.id}`} className="kk-notif-item">
                  <div className="kk-notif-item-head">
                    <div className="kk-notif-item-meta">
                      <Badge tone="info">Request Tambah Waktu</Badge>
                      <Badge tone="danger">Menunggu</Badge>
                      <strong>{req.room_name}</strong>
                      <span className="kk-muted">{formatTime(req.requested_at)}</span>
                    </div>
                    <strong>
                      +{req.duration_minutes} menit · {formatIDR(req.estimated_amount)}
                    </strong>
                  </div>
                  {req.note ? <p className="kk-hint" style={{ margin: 0 }}>Catatan: {req.note}</p> : null}
                  <div className="kk-row">
                    <Button
                      size="sm"
                      variant="success"
                      loading={busyId === req.id}
                      disabled={busyId !== null && busyId !== req.id}
                      onClick={() => void handleApproveExtension(req)}
                    >
                      Setujui
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId !== null}
                      onClick={() => void handleRejectExtension(req)}
                    >
                      Tolak
                    </Button>
                  </div>
                </li>
              ))}

              {fnbOrders.map((order) => (
                <li key={`fnb-${order.id}`} className="kk-notif-item">
                  <div className="kk-notif-item-head">
                    <div className="kk-notif-item-meta">
                      <Badge tone="warning">Pesanan F&amp;B</Badge>
                      <Badge tone={order.status === 'pending' ? 'danger' : 'info'}>
                        {labelFor(FNB_ORDER_STATUS_LABELS, order.status)}
                      </Badge>
                      <strong>{order.room_name}</strong>
                      <span className="kk-muted">{formatTime(order.ordered_at)}</span>
                    </div>
                    <strong>{formatIDR(order.subtotal_amount)}</strong>
                  </div>
                  <ul className="kk-notif-item-lines">
                    {order.items.map((item) => (
                      <li key={item.id}>
                        {item.quantity}x {item.item_name} ({formatIDR(item.subtotal)})
                      </li>
                    ))}
                  </ul>
                  {order.note ? <p className="kk-hint" style={{ margin: 0 }}>Catatan: {order.note}</p> : null}
                  <div className="kk-row">
                    {order.status === 'pending' ? (
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyId === order.id}
                        disabled={busyId !== null && busyId !== order.id}
                        onClick={() => void handleProcessFnb(order)}
                      >
                        Proses
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="success"
                      loading={busyId === order.id}
                      disabled={busyId !== null && busyId !== order.id}
                      onClick={() => void handleDeliverFnb(order)}
                    >
                      Diantar / Selesai
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId !== null}
                      onClick={() => void handleRejectFnb(order)}
                    >
                      Tolak
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );

  const mobileHeaderSlot =
    isMobile && typeof document !== 'undefined'
      ? document.getElementById('kk-mobile-header-actions')
      : null;
  const mobileSidebarSlot =
    isMobile && typeof document !== 'undefined'
      ? document.getElementById('kk-mobile-sidebar-actions')
      : null;

  return (
    <div data-testid="cashier-notification-center">
      {isMobile && mobileHeaderSlot && mobileSidebarSlot ? (
        <>
          {createPortal(soundAndReminderControls, mobileSidebarSlot)}
          {createPortal(notificationDropdown, mobileHeaderSlot)}
        </>
      ) : (
        <div className="kk-cashier-topbar" role="region" aria-label="Kontrol notifikasi dan suara">
          {soundAndReminderControls}
          {notificationDropdown}
        </div>
      )}

      {pendingCount > 0 && !panelOpen ? (
        <div className="kk-notif-banner" role="alert">
          <div className="kk-row">
            <Badge tone="danger">Baru</Badge>
            <span>
              {pendingFnbCount > 0 ? `${pendingFnbCount} Pesanan F&B` : ''}
              {pendingFnbCount > 0 && pendingExtCount > 0 ? ' · ' : ''}
              {pendingExtCount > 0 ? `${pendingExtCount} Request Tambah Waktu` : ''} menunggu konfirmasi.
            </span>
          </div>
          <Button size="sm" variant="primary" onClick={() => setPanelOpen(true)}>
            Tindak Lanjuti
          </Button>
        </div>
      ) : null}
    </div>
  );
}
