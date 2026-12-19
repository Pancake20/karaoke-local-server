import { useId, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ApiError, errorMessage } from '@karaoke/api-client';
import { formatDateTime, validateBrandingForm } from '@karaoke/shared';
import type { Branding, BrandingInput, FormErrors } from '@karaoke/shared';
import {
  Alert,
  Button,
  Card,
  Field,
  LoadingState,
  PageHeader,
  TextArea,
  TextInput,
  useResource,
  useToast,
} from '@karaoke/ui';
import { api } from '../api';

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.isNotFound;
}

export function BrandingPage() {
  const branding = useResource<Branding>(() => api.getBranding(), []);
  const [unavailable, setUnavailable] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [formVersion, setFormVersion] = useState(0);

  const handleRetry = () => {
    setUnavailable(false);
    branding.reload();
  };

  const unavailableState = (
    <Alert
      tone="warning"
      title="Fitur branding belum tersedia di server lokal (404)"
      actions={
        <Button size="sm" variant="secondary" onClick={handleRetry}>
          Muat ulang
        </Button>
      }
    >
      Endpoint aditif <span className="kk-mono">GET/PUT /api/local/branding</span> merespons 404 dari server lokal ini.
      Tidak ada data yang dapat ditampilkan atau diubah sampai backend menyediakan endpoint tersebut (lihat
      <span className="kk-mono"> docs/API_GAPS.md</span>). Nilai bawaan situs tetap dipakai oleh halaman lain.
    </Alert>
  );

  const notFound = unavailable || isNotFound(branding.error);
  const lastUpdated = updatedAt ?? branding.data?.updated_at ?? null;

  return (
    <div>
      <PageHeader
        title="Branding"
        subtitle="Identitas visual site untuk tampilan kasir, tablet, dan struk."
        actions={
          <Button variant="secondary" onClick={handleRetry} loading={branding.loading && Boolean(branding.data)}>
            Muat ulang
          </Button>
        }
      />

      <Alert tone="info" title="Endpoint aditif">
        Branding memakai endpoint aditif <span className="kk-mono">GET</span> dan{' '}
        <span className="kk-mono">PUT /api/local/branding</span> dengan token portal owner. Bila server mengembalikan
        404, halaman ini menampilkan status tidak tersedia secara jelas.
      </Alert>

      {branding.loading && !branding.data ? <LoadingState label="Memuat branding…" /> : null}

      {notFound ? unavailableState : null}

      {branding.error && !notFound ? (
        <Alert
          tone="danger"
          title="Gagal memuat branding"
          actions={
            <Button size="sm" variant="secondary" onClick={handleRetry}>
              Coba lagi
            </Button>
          }
        >
          {errorMessage(branding.error)}
        </Alert>
      ) : null}

      {branding.data && !notFound ? (
        <Card
          title="Identitas Site"
          subtitle={lastUpdated ? `Terakhir diperbarui ${formatDateTime(lastUpdated)}` : undefined}
        >
          <LogoUpload
            branding={branding.data}
            onChanged={(updated) => {
              branding.setData(updated);
              if (updated.updated_at) setUpdatedAt(updated.updated_at);
            }}
          />
          <BrandingForm
            key={formVersion}
            initial={branding.data}
            onSaved={(updated) => {
              branding.setData(updated);
              setUpdatedAt(updated.updated_at ?? new Date().toISOString());
              setFormVersion((current) => current + 1);
            }}
            onUnavailable={() => setUnavailable(true)}
          />
        </Card>
      ) : null}
    </div>
  );
}

function LogoUpload({ branding, onChanged }: { branding: Branding; onChanged: (branding: Branding) => void }) {
  const toast = useToast();
  const inputId = useId();
  const statusId = `${inputId}-status`;
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const logoUrl = branding.logo_url.trim();
  const siteName = branding.site_name.trim() || 'Karaoke';
  const busy = uploading || deleting;

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const updated = await api.uploadBrandingLogo(file);
      onChanged(updated);
      toast.notify('Logo diperbarui.', 'success');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const handleDelete = async () => {
    setError(null);
    setDeleting(true);
    try {
      const updated = await api.deleteBrandingLogo();
      onChanged(updated);
      toast.notify('Logo dihapus.', 'success');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="kk-logo-editor" aria-labelledby={`${inputId}-heading`}>
      <h4 id={`${inputId}-heading`} className="kk-logo-heading">
        Logo
      </h4>
      <div className="kk-logo-preview">
        {logoUrl ? (
          <img className="kk-logo-preview-image" src={logoUrl} alt={`Logo ${siteName}`} />
        ) : (
          <p className="kk-logo-empty">Belum ada logo. Portal login memakai wordmark default.</p>
        )}
      </div>
      {error ? (
        <Alert tone="danger" title="Gagal memperbarui logo">
          {error}
        </Alert>
      ) : null}
      <Field
        label="Unggah Logo"
        htmlFor={inputId}
        hint="PNG, JPEG, atau WebP, maksimal 1 MB. Logo otomatis menyesuaikan ukuran di portal login."
      >
        <input
          id={inputId}
          type="file"
          className="kk-file-input"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          disabled={busy}
          aria-busy={uploading || undefined}
        />
      </Field>
      {uploading || logoUrl ? (
        <div className="kk-logo-actions">
          {uploading ? (
            <span id={statusId} className="kk-hint" role="status">
              Mengunggah logo…
            </span>
          ) : null}
          {logoUrl ? (
            <Button variant="secondary" size="sm" onClick={handleDelete} loading={deleting} disabled={uploading}>
              Hapus logo
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function BrandingForm({
  initial,
  onSaved,
  onUnavailable,
}: {
  initial: Branding;
  onSaved: (branding: Branding) => void;
  onUnavailable: () => void;
}) {
  const toast = useToast();
  const [siteName, setSiteName] = useState(initial.site_name);
  const [tagline, setTagline] = useState(initial.tagline);
  const [primaryColor, setPrimaryColor] = useState(initial.primary_color);
  const [secondaryColor, setSecondaryColor] = useState(initial.secondary_color);
  const [receiptFooter, setReceiptFooter] = useState(initial.receipt_footer);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isHex = (value: string) => /^#[0-9a-fA-F]{6}$/.test(value);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const payload: BrandingInput = {
      site_name: siteName.trim(),
      tagline: tagline.trim(),
      primary_color: primaryColor.trim(),
      secondary_color: secondaryColor.trim(),
      receipt_footer: receiptFooter.trim(),
    };
    const validation = validateBrandingForm(payload);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSaving(true);
    try {
      const updated = await api.updateBranding(payload);
      toast.notify('Branding site disimpan.', 'success');
      onSaved(updated);
    } catch (caught) {
      if (isNotFound(caught)) {
        onUnavailable();
      } else {
        setServerError(errorMessage(caught));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      {serverError ? (
        <Alert tone="danger" title="Gagal menyimpan branding">
          {serverError}
        </Alert>
      ) : null}
      <div className="kk-form-row">
        <TextInput
          label="Nama Site"
          value={siteName}
          onChange={(event) => setSiteName(event.target.value)}
          error={errors.site_name}
          required
        />
        <TextInput
          label="Tagline"
          value={tagline}
          onChange={(event) => setTagline(event.target.value)}
          placeholder="Nyanyi sepuasnya"
        />
      </div>
      <div className="kk-form-row">
        <div>
          <TextInput
            label="Warna Primer"
            value={primaryColor}
            onChange={(event) => setPrimaryColor(event.target.value)}
            error={errors.primary_color}
            hint="Format #RRGGBB."
            required
          />
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: '2rem',
              height: '1rem',
              borderRadius: 4,
              border: '1px solid rgba(255,255,255,0.2)',
              background: isHex(primaryColor) ? primaryColor : 'transparent',
            }}
          />
        </div>
        <div>
          <TextInput
            label="Warna Sekunder"
            value={secondaryColor}
            onChange={(event) => setSecondaryColor(event.target.value)}
            error={errors.secondary_color}
            hint="Format #RRGGBB."
            required
          />
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: '2rem',
              height: '1rem',
              borderRadius: 4,
              border: '1px solid rgba(255,255,255,0.2)',
              background: isHex(secondaryColor) ? secondaryColor : 'transparent',
            }}
          />
        </div>
      </div>
      <TextArea
        label="Footer Struk"
        value={receiptFooter}
        onChange={(event) => setReceiptFooter(event.target.value)}
        rows={2}
        placeholder="Terima kasih telah berkaraoke!"
      />
      <Button type="submit" loading={saving}>
        Simpan Branding
      </Button>
    </form>
  );
}
