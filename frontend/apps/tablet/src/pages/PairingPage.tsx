import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { errorMessage } from '@karaoke/api-client';
import type { DeviceSession } from '@karaoke/api-client';
import { APP_NAME, PAIRING_CODE_LENGTH, validatePairingCode } from '@karaoke/shared';
import type { FormErrors } from '@karaoke/shared';
import type { AuthLogo } from '@karaoke/ui';
import {
  Alert,
  AuthLayout,
  Button,
  PlaybackIcon,
  QueueIcon,
  SearchIcon,
  TextInput,
  VolumeIcon,
} from '@karaoke/ui';
import { api } from '../api';

export interface PairingPageProps {
  initialCode?: string;
  notice?: string | null;
  onPaired: (session: DeviceSession) => void;
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '').slice(0, PAIRING_CODE_LENGTH);
}

export function PairingPage({ initialCode = '', notice = null, onPaired }: PairingPageProps) {
  const [code, setCode] = useState(() => digitsOnly(initialCode));
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pairing, setPairing] = useState(false);
  const [logo, setLogo] = useState<AuthLogo | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getBranding()
      .then((branding) => {
        if (cancelled) return;
        const url = branding.logo_url.trim();
        if (!url) return;
        setLogo({ url, alt: branding.site_name || APP_NAME });
      })
      .catch(() => {
        // Branding is optional; keep the default wordmark when it fails to load.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validatePairingCode(code);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setPairing(true);
    try {
      const response = await api.pairDevice({ pairing_code: code, device_type: 'tablet' });
      onPaired({
        token: response.device_token,
        deviceType: 'tablet',
        roomId: response.room_id,
        roomName: response.room_name,
        siteName: response.site_name,
      });
    } catch (caught) {
      setServerError(errorMessage(caught));
    } finally {
      setPairing(false);
    }
  };

  return (
    <AuthLayout
      wordmark={APP_NAME}
      logo={logo}
      summary="Kendalikan lagu dan pemutar ruangan dari tablet ini."
      facts={[
        { label: 'Antrean lagu', icon: <QueueIcon /> },
        { label: 'Pencarian YouTube', icon: <SearchIcon /> },
        { label: 'Putar dan jeda', icon: <PlaybackIcon /> },
        { label: 'Volume', icon: <VolumeIcon /> },
      ]}
    >
      <h1 className="kk-auth-title">Tablet Ruangan</h1>
      <p className="kk-auth-sub">Pasangkan tablet ini ke ruangan dengan kode 6 digit dari kasir.</p>
      {notice ? (
        <Alert tone="warning" title="Perangkat tidak terhubung">
          {notice}
        </Alert>
      ) : null}
      <form onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Pairing gagal">
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Kode pairing"
          className="kk-auth-code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          value={code}
          onChange={(event) => setCode(digitsOnly(event.target.value))}
          error={errors.pairing_code}
          placeholder="000000"
          autoFocus
          required
        />
        <Button
          type="submit"
          size="lg"
          block
          loading={pairing}
          className="kk-touch-btn"
          disabled={code.length !== PAIRING_CODE_LENGTH}
        >
          Pasangkan Tablet
        </Button>
        <p className="kk-auth-note">Kode dibuat dari menu Perangkat di portal kasir dan hanya bisa dipakai sekali.</p>
      </form>
    </AuthLayout>
  );
}
