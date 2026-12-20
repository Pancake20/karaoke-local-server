// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AuditLog } from '@karaoke/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { AuditLogsPage } from './AuditLogsPage';

vi.mock('../api', () => ({
  api: {
    listSites: vi.fn(),
    auditLogs: vi.fn(),
  },
}));

const UUID = '12345678-1234-4abc-8def-1234567890ab';
const LONG_NOTE = 'n'.repeat(50);

const logs: AuditLog[] = [
  {
    id: 'log-1',
    actor: 'owner@example.com',
    site_code: 'JKT-01',
    action: 'subscription.updated',
    metadata: {
      subscription_id: UUID,
      status: 'past_due',
      note: LONG_NOTE,
      extra: 'fourth value',
      ignored: null,
    },
    created_at: '2026-12-19T08:00:00.000Z',
  },
  {
    id: 'log-2',
    actor: 'System',
    site_code: null,
    action: 'heartbeat',
    metadata: {},
    created_at: '2026-12-19T07:00:00.000Z',
  },
];

beforeEach(() => {
  vi.mocked(api.listSites).mockResolvedValue([]);
  vi.mocked(api.auditLogs).mockResolvedValue(logs);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('superadmin AuditLogsPage metadata', () => {
  it('shows a friendly metadata summary instead of raw JSON', async () => {
    render(<AuditLogsPage />);

    const summary = await screen.findByText(/subscription_id: 12345678…/);
    expect(summary.textContent).toContain(`status: past_due`);
    expect(summary.textContent).toContain(`note: ${'n'.repeat(31)}…`);
    expect(summary.textContent).toContain('+1 lainnya');
    expect(summary.textContent).not.toContain(UUID);
    expect(summary.textContent).not.toContain(LONG_NOTE);
    expect(summary.getAttribute('title')).toBeNull();
    expect(document.querySelector('[title*="subscription_id"]')).toBeNull();

    const rows = screen.getAllByRole('row');
    expect(rows.length).toBe(3);
    expect(within(rows[2]).queryByRole('button', { name: 'Lihat detail' })).toBeNull();
  });

  it('opens a key/value detail modal and returns focus to the trigger on Escape', async () => {
    render(<AuditLogsPage />);

    const trigger = await screen.findByRole('button', { name: 'Lihat detail' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Detail Metadata' });
    expect(dialog.querySelector('dl')).toBeTruthy();
    expect(within(dialog).getByText('subscription_id')).toBeTruthy();
    expect(within(dialog).getByText(UUID)).toBeTruthy();
    expect(within(dialog).getByText(LONG_NOTE)).toBeTruthy();
    expect(within(dialog).getByText('fourth value')).toBeTruthy();
    expect(within(dialog).getByText('ignored')).toBeTruthy();
    expect(within(dialog).getByText('null')).toBeTruthy();
    expect(dialog.textContent).not.toContain('{"subscription_id"');

    const closeButton = within(dialog).getByRole('button', { name: 'Tutup' });
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes the detail modal with the close button and restores focus', async () => {
    render(<AuditLogsPage />);

    const trigger = await screen.findByRole('button', { name: 'Lihat detail' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Detail Metadata' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tutup' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
