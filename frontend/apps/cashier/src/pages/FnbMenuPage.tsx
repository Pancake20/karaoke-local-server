import { useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import {
  FNB_GROUP_LABELS,
  FNB_STOCK_MODE_LABELS,
  can,
  formatIDR,
  labelFor,
  validateFnbItemForm,
} from '@karaoke/shared';
import type {
  FnbCategoryType,
  FnbItem,
  FnbStockMode,
  FormErrors,
  LocalRole,
} from '@karaoke/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CheckboxField,
  DataTable,
  Field,
  LoadingState,
  Modal,
  PageHeader,
  Select,
  TextArea,
  TextInput,
  alertError,
  alertSuccess,
  confirmAction,
  useResource,
} from '@karaoke/ui';
import type { Column } from '@karaoke/ui';
import { api } from '../api';

export function FnbMenuPage({
  role,
  onNavigate,
}: {
  role: LocalRole;
  onNavigate: (to: string) => void;
}) {
  if (!can(role, 'fnb.manage')) {
    return (
      <Alert
        tone="warning"
        title="Akses ditolak"
        actions={
          <Button size="sm" variant="secondary" onClick={() => onNavigate('/')}>
            Ke Dashboard
          </Button>
        }
      >
        Hanya owner yang dapat mengelola menu dan stok F&amp;B.
      </Alert>
    );
  }
  return <FnbMenuContent />;
}

function FnbMenuContent() {
  const items = useResource<FnbItem[]>(() => api.listFnbItems(), []);
  const [categoryFilter, setCategoryFilter] = useState<'all' | FnbCategoryType>('all');
  const [editingItem, setEditingItem] = useState<FnbItem | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAdjustStock = async (item: FnbItem, delta: number) => {
    const nextQty = Math.max(0, item.stock_quantity + delta);
    setBusyId(item.id);
    try {
      await api.updateFnbItem(item.id, { stock_quantity: nextQty });
      items.reload();
    } catch (caught) {
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAvailable = async (item: FnbItem) => {
    setBusyId(item.id);
    try {
      await api.updateFnbItem(item.id, { is_available: !item.is_available });
      void alertSuccess(
        !item.is_available ? `${item.name} ditandai Tersedia.` : `${item.name} ditandai Habis.`,
      );
      items.reload();
    } catch (caught) {
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (item: FnbItem) => {
    const confirmed = await confirmAction({
      title: 'Hapus item F&B?',
      text: `Hapus item "${item.name}"? Item yang sudah pernah dipesan tidak dapat dihapus dan sebaiknya dinonaktifkan.`,
      confirmLabel: 'Hapus',
      danger: true,
    });
    if (!confirmed) return;

    setBusyId(item.id);
    try {
      await api.deleteFnbItem(item.id);
      void alertSuccess(`Item ${item.name} dihapus.`);
      items.reload();
    } catch (caught) {
      void alertError(errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  };

  const filteredItems = (items.data ?? []).filter((item) => {
    const itemCategory = item.category ?? item.group_type;
    return categoryFilter === 'all' || itemCategory === categoryFilter;
  });

  const itemColumns: Column<FnbItem>[] = [
    {
      key: 'item',
      header: 'Item',
      render: (item) => {
        const itemCategory = item.category ?? item.group_type ?? 'drink';
        return (
          <div className="kk-row" style={{ flexWrap: 'nowrap' }}>
            {item.image_url ? (
              <img
                className="kk-fnb-thumb"
                src={item.image_url}
                alt={item.name}
                width={56}
                height={56}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="kk-fnb-thumb-placeholder" aria-hidden="true">
                F&amp;B
              </span>
            )}
            <div>
              <div style={{ fontWeight: 600 }}>{item.name}</div>
              <div style={{ marginTop: '0.2rem' }}>
                <Badge tone={itemCategory === 'food' ? 'warning' : 'info'}>
                  {labelFor(FNB_GROUP_LABELS, itemCategory)}
                </Badge>
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'price',
      header: 'Harga',
      render: (item) => <span className="kk-nowrap">{formatIDR(item.price)}</span>,
    },
    {
      key: 'stock',
      header: 'Stok / Ketersediaan',
      render: (item) =>
        item.stock_mode === 'tracked' ? (
          <div className="kk-row">
            <Badge tone={item.stock_quantity > 0 && item.is_available ? 'success' : 'danger'}>
              Stok: {item.stock_quantity}
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyId === item.id || item.stock_quantity <= 0}
              aria-label={`Kurangi stok ${item.name}`}
              onClick={() => void handleAdjustStock(item, -1)}
            >
              -1
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyId === item.id}
              aria-label={`Tambah stok ${item.name}`}
              onClick={() => void handleAdjustStock(item, 1)}
            >
              +1
            </Button>
          </div>
        ) : (
          <div className="kk-row">
            <Badge tone={item.is_available ? 'success' : 'danger'}>
              {item.is_available ? 'Tersedia' : 'Habis'}
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              disabled={busyId === item.id}
              onClick={() => void handleToggleAvailable(item)}
            >
              {item.is_available ? 'Tandai Habis' : 'Tandai Tersedia'}
            </Button>
          </div>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (item) => (
        <Badge tone={item.is_active ? 'info' : 'neutral'}>
          {item.is_active ? 'Aktif' : 'Nonaktif'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (item) => (
        <div className="kk-row">
          <Button size="sm" variant="secondary" onClick={() => setEditingItem(item)}>
            Ubah
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={busyId === item.id}
            onClick={() => void handleDeleteItem(item)}
          >
            Hapus
          </Button>
        </div>
      ),
    },
  ];

  const loading = items.loading && !items.data;
  const error = items.error;

  return (
    <div>
      <PageHeader
        title="Menu & Stok F&B"
        subtitle="Kelola item menu Makanan & Minuman, harga, stok terukur maupun tersedia/habis, serta foto item."
        actions={
          <Button variant="primary" onClick={() => setCreatingItem(true)}>
            Tambah Item F&amp;B
          </Button>
        }
      />

      {loading ? <LoadingState label="Memuat menu F&B…" /> : null}

      {error ? (
        <Alert
          tone="danger"
          title="Gagal memuat menu F&B"
          actions={
            <Button size="sm" variant="secondary" onClick={items.reload}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(error)}
        </Alert>
      ) : null}

      <Card
        title="Daftar Item F&B"
        actions={
          <div className="kk-row" role="tablist" aria-label="Filter kategori F&B">
            {(['all', 'food', 'drink'] as const).map((cat) => (
              <Button
                key={cat}
                size="sm"
                role="tab"
                aria-selected={categoryFilter === cat}
                variant={categoryFilter === cat ? 'primary' : 'secondary'}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat === 'all' ? 'Semua' : labelFor(FNB_GROUP_LABELS, cat)}
              </Button>
            ))}
          </div>
        }
      >
        <DataTable
          columns={itemColumns}
          rows={filteredItems}
          rowKey={(item) => item.id}
          empty="Belum ada item F&B. Klik Tambah Item F&B untuk membuat menu pertama."
        />
      </Card>

      {creatingItem || editingItem ? (
        <ItemFormModal
          initial={editingItem}
          onClose={() => {
            setCreatingItem(false);
            setEditingItem(null);
          }}
          onSaved={() => {
            setCreatingItem(false);
            setEditingItem(null);
            items.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ItemFormModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: FnbItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const fileInputId = useId();
  const [category, setCategory] = useState<FnbCategoryType>(
    initial?.category ?? initial?.group_type ?? 'food',
  );
  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [price, setPrice] = useState(String(initial?.price ?? 0));
  const [stockMode, setStockMode] = useState<FnbStockMode>(initial?.stock_mode ?? 'untracked');
  const [stockQuantity, setStockQuantity] = useState(String(initial?.stock_quantity ?? 0));
  const [isAvailable, setIsAvailable] = useState(initial?.is_available ?? true);
  const [isActive, setIsActive] = useState(initial?.is_active ?? true);
  const [imageUrl, setImageUrl] = useState(initial?.image_url ?? '');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setServerError('Ukuran foto maksimal 1 MB.');
      event.currentTarget.value = '';
      return;
    }
    setServerError(null);
    if (initial) {
      setUploadingImage(true);
      try {
        const updated = await api.uploadFnbItemImage(initial.id, file);
        setImageUrl(updated.image_url);
        void alertSuccess('Foto item diperbarui.');
      } catch (caught) {
        setServerError(errorMessage(caught));
      } finally {
        setUploadingImage(false);
        event.currentTarget.value = '';
      }
    } else {
      setPendingFile(file);
    }
  };

  const handleDeleteImage = async () => {
    if (!initial) {
      setPendingFile(null);
      return;
    }
    setUploadingImage(true);
    try {
      const updated = await api.deleteFnbItemImage(initial.id);
      setImageUrl(updated.image_url);
      void alertSuccess('Foto item dihapus.');
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const priceInt = Number.parseInt(price, 10);
    const stockInt = stockMode === 'tracked' ? Number.parseInt(stockQuantity, 10) : 0;

    const validation = validateFnbItemForm({
      category,
      name,
      price: priceInt,
      stock_mode: stockMode,
      stock_quantity: stockInt,
    });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        category,
        name: name.trim(),
        description: description.trim() || undefined,
        price: priceInt,
        stock_mode: stockMode,
        stock_quantity: stockMode === 'tracked' ? stockInt : 0,
        is_available: isAvailable,
        is_active: isActive,
      };
      if (initial) {
        await api.updateFnbItem(initial.id, payload);
        void alertSuccess('Item F&B diperbarui.');
      } else {
        const created = await api.createFnbItem(payload);
        if (pendingFile) {
          await api.uploadFnbItemImage(created.id, pendingFile);
        }
        void alertSuccess('Item F&B ditambahkan.');
      }
      onSaved();
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      title={initial ? 'Ubah Item F&B' : 'Tambah Item F&B'}
      onClose={saving ? undefined : onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button type="submit" form="fnb-item-form" loading={saving}>
            Simpan
          </Button>
        </>
      }
    >
      <form id="fnb-item-form" onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal menyimpan item">
            {serverError}
          </Alert>
        ) : null}
        <div className="kk-form-row">
          <Select
            label="Kategori"
            value={category}
            onChange={(e) => setCategory(e.target.value as FnbCategoryType)}
            options={[
              { value: 'food', label: FNB_GROUP_LABELS.food },
              { value: 'drink', label: FNB_GROUP_LABELS.drink },
            ]}
            error={errors.category}
            required
          />
          <TextInput
            label="Nama Item"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            placeholder="Contoh: Kentang Goreng, Red Label 750ml, Mojito"
            required
          />
        </div>
        <TextArea
          label="Deskripsi (opsional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
        />
        <div className="kk-form-row">
          <TextInput
            label="Harga (Rp)"
            type="number"
            min={0}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            error={errors.price}
            required
          />
          <Select
            label="Mode Stok"
            value={stockMode}
            onChange={(e) => setStockMode(e.target.value as FnbStockMode)}
            options={[
              { value: 'tracked', label: FNB_STOCK_MODE_LABELS.tracked },
              { value: 'untracked', label: FNB_STOCK_MODE_LABELS.untracked },
            ]}
            error={errors.stock_mode}
            required
          />
        </div>
        {stockMode === 'tracked' ? (
          <TextInput
            label="Jumlah Stok"
            type="number"
            min={0}
            value={stockQuantity}
            onChange={(e) => setStockQuantity(e.target.value)}
            error={errors.stock_quantity}
            hint="Stok berkurang otomatis saat tamu memesan dan kembali otomatis jika pesanan ditolak."
            required
          />
        ) : null}
        <div className="kk-row" style={{ marginBottom: '0.75rem' }}>
          <CheckboxField
            label="Tersedia untuk dipesan"
            checked={isAvailable}
            onChange={(e) => setIsAvailable(e.target.checked)}
          />
          <CheckboxField
            label="Item aktif"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
          />
        </div>
        <Field
          label="Foto Item (opsional)"
          htmlFor={fileInputId}
          hint="PNG, JPEG, atau WebP, maksimal 1 MB."
        >
          {imageUrl ? (
            <div className="kk-row" style={{ marginBottom: '0.5rem' }}>
              <img className="kk-fnb-thumb" src={imageUrl} alt={name || 'Foto item'} width={56} height={56} />
              <Button size="sm" variant="secondary" onClick={() => void handleDeleteImage()} loading={uploadingImage}>
                Hapus foto
              </Button>
            </div>
          ) : null}
          <input
            id={fileInputId}
            type="file"
            className="kk-file-input"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => void handleFileSelect(e)}
            disabled={uploadingImage || saving}
          />
          {pendingFile ? <p className="kk-hint">File siap diunggah: {pendingFile.name}</p> : null}
        </Field>
      </form>
    </Modal>
  );
}
