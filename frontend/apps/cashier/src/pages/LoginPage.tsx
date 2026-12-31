import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { LocalSession } from '@karaoke/api-client';
import { ApiError, errorMessage } from '@karaoke/api-client';
import { APP_NAME, validateLogin } from '@karaoke/shared';
import type { FormErrors } from '@karaoke/shared';
import type { AuthLogo } from '@karaoke/ui';
import {
  Alert,
  AuthLayout,
  Button,
  DevicesIcon,
  ReceiptIcon,
  ReportsIcon,
  RoomsIcon,
  SessionsIcon,
  TextInput,
} from '@karaoke/ui';
import { api } from '../api';

export interface LoginPageProps {
  onLoggedIn: (session: LocalSession) => void;
}

export function LoginPage({ onLoggedIn }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverErrorTitle, setServerErrorTitle] = useState<string>('Gagal masuk');
  const [submitting, setSubmitting] = useState(false);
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
    setServerErrorTitle('Gagal masuk');
    const validation = validateLogin({ email, password });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSubmitting(true);
    try {
      const response = await api.login(email.trim(), password);
      onLoggedIn({ token: response.token, user: response.user });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'shift_not_open') {
        setServerErrorTitle('Shift belum dibuka');
      }
      setServerError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      wordmark={APP_NAME}
      logo={logo}
      summary="Operasikan ruangan, sesi, transaksi, dan laporan site ini."
      facts={[
        { label: 'Ruangan', icon: <RoomsIcon /> },
        { label: 'Sesi', icon: <SessionsIcon /> },
        { label: 'Transaksi', icon: <ReceiptIcon /> },
        { label: 'Laporan', icon: <ReportsIcon /> },
        { label: 'Perangkat', icon: <DevicesIcon /> },
      ]}
    >
      <h1 className="kk-auth-title">Masuk ke portal kasir</h1>
      <p className="kk-auth-sub">Gunakan akun owner atau kasir yang terdaftar di server lokal site ini.</p>
      <form onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title={serverErrorTitle}>
            {serverError}
          </Alert>
        ) : null}
        <TextInput
          label="Email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          required
        />
        <TextInput
          label="Kata sandi"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          required
        />
        <Button type="submit" size="lg" block loading={submitting}>
          Masuk
        </Button>
        <p className="kk-auth-note">Kode pairing tablet dibuat dari menu Perangkat setelah masuk.</p>
      </form>
    </AuthLayout>
  );
}
