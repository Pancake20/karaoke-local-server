// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from './LoginPage';

vi.mock('../api', () => ({
  api: { login: vi.fn() },
}));

afterEach(cleanup);

describe('superadmin LoginPage', () => {
  it('renders the portal identity and validates an empty submit', () => {
    const onLoggedIn = vi.fn();
    const { container } = render(<LoginPage onLoggedIn={onLoggedIn} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Masuk ke portal superadmin' })).toBeTruthy();
    expect(screen.getByText('Kelola site, lisensi, langganan, dan tagihan dari satu tempat.')).toBeTruthy();
    expect(screen.getByText('Telemetri')).toBeTruthy();
    expect(container.querySelector('.kk-auth-vignette')).toBeTruthy();
    expect(container.querySelectorAll('.kk-auth-fact svg[aria-hidden="true"]').length).toBe(5);

    fireEvent.click(screen.getByRole('button', { name: 'Masuk' }));

    expect(screen.getByText('Email wajib diisi.')).toBeTruthy();
    expect(screen.getByText('Kata sandi wajib diisi.')).toBeTruthy();
    expect(onLoggedIn).not.toHaveBeenCalled();
  });
});
