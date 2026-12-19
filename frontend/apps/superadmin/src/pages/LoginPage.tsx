import { useState } from 'react';
import type { FormEvent } from 'react';
import type { CloudSession } from '@karaoke/api-client';
import { errorMessage } from '@karaoke/api-client';
import { APP_NAME, validateLogin } from '@karaoke/shared';
import type { FormErrors } from '@karaoke/shared';
import {
  Alert,
  AuthLayout,
  Button,
  LicenseIcon,
  ReceiptIcon,
  SiteIcon,
  SubscriptionIcon,
  TelemetryIcon,
  TextInput,
} from '@karaoke/ui';
import { api } from '../api';

export interface LoginPageProps {
  onLoggedIn: (session: CloudSession) => void;
}

export function LoginPage({ onLoggedIn }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validation = validateLogin({ email, password });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;
    setSubmitting(true);
    try {
      const response = await api.login(email.trim(), password);
      onLoggedIn({ token: response.token, user: response.user });
    } catch (error) {
      setServerError(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      wordmark={APP_NAME}
      summary="Kelola site, lisensi, langganan, dan tagihan dari satu tempat."
      facts={[
        { label: 'Site', icon: <SiteIcon /> },
        { label: 'Lisensi', icon: <LicenseIcon /> },
        { label: 'Langganan', icon: <SubscriptionIcon /> },
        { label: 'Tagihan', icon: <ReceiptIcon /> },
        { label: 'Telemetri', icon: <TelemetryIcon /> },
      ]}
    >
      <h1 className="kk-auth-title">Masuk ke portal superadmin</h1>
      <p className="kk-auth-sub">Gunakan akun superadmin Central Cloud.</p>
      <form onSubmit={handleSubmit} noValidate>
        {serverError ? (
          <Alert tone="danger" title="Gagal masuk">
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
        <p className="kk-auth-note">Hanya akun dengan role superadmin yang dapat mengakses portal ini.</p>
      </form>
    </AuthLayout>
  );
}
