/// <reference types="vitest/jsdom" />

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../lib/api';
import { AdminSessionSuspendedContext } from '@/lib/admin-session-status';
import { settingsApi } from '../services/settings.service';
import { SettingsPage } from './SettingsPage';
import type { TimeframeSetting } from '../types/settings.types';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const mockTimeframes: TimeframeSetting[] = [
  {
    id: 'tf-1',
    code: '0-3-months',
    name_en: '0–3 Months',
    name_ar: '٠-٣ أشهر',
    min_months: 0,
    max_months: 3,
    display_order: 1,
    status: 'draft',
    referenced_cases_count: 0,
    created_at: '2026-11-05T00:00:00Z',
    updated_at: '2026-11-05T00:00:00Z',
  },
];

function renderWithClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      {ui}
    </QueryClientProvider>
  );
}

function stubSettingsRequests() {
  const request = vi.fn(async (_path: string) => Response.json({ data: [] }));
  vi.stubGlobal('fetch', request);
  return request;
}

const providersPath = '/admin/api/settings/ai-providers';

describe('SettingsPage', () => {
  it('renders settings interface for admin role with add button and mutation capabilities', async () => {
    vi.spyOn(settingsApi, 'listTimeframes').mockResolvedValue({
      data: mockTimeframes,
    });

    renderWithClient(<SettingsPage role="admin" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Clinic Settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Timeframe' })).toBeInTheDocument();
    expect(screen.queryByText(/Staff Read-Only Mode/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('0-3-months')).toBeInTheDocument();
    });

    // Clicking Add Timeframe opens the form dialog
    fireEvent.click(screen.getByRole('button', { name: 'Add Timeframe' }));
    expect(screen.getByRole('dialog', { name: 'Create Timeframe Option' })).toBeInTheDocument();
  });

  it('renders read-only banner and hides add button for staff role', async () => {
    vi.spyOn(settingsApi, 'listTimeframes').mockResolvedValue({
      data: mockTimeframes,
    });

    renderWithClient(<SettingsPage role="staff" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Clinic Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Timeframe' })).not.toBeInTheDocument();
    expect(screen.getByText(/Staff Read-Only Mode/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('0-3-months')).toBeInTheDocument();
    });

    // Action buttons are disabled for staff
    const editBtn = screen.getByRole('button', { name: 'Edit' });
    expect(editBtn).toBeDisabled();
  });

  it('triggers onExpired callback when session expires (401)', async () => {
    const onExpired = vi.fn();
    vi.spyOn(settingsApi, 'listTimeframes').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Session expired.')
    );

    renderWithClient(<SettingsPage role="admin" onExpired={onExpired} />);

    await waitFor(() => {
      expect(onExpired).toHaveBeenCalledTimes(1);
    });
  });

  it('opens AI Providers with the keyboard and keeps a dirty form across tab changes', async () => {
    const request = stubSettingsRequests();
    const user = userEvent.setup();
    const registerBlocker = vi.fn();
    renderWithClient(<SettingsPage role="admin" aiProviderSettingsEnabled registerBlocker={registerBlocker} />);
    expect(request.mock.calls.some(([path]) => path === providersPath)).toBe(false);

    const tab = screen.getByRole('tab', { name: 'AI Providers' });
    screen.getByRole('tab', { name: 'Verification' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(tab).toHaveFocus();
    expect(tab).toHaveAttribute('aria-selected', 'true');
    await screen.findByText('No AI providers saved yet.');
    await user.click(screen.getByRole('button', { name: 'Add provider' }));
    await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'Unsubmitted provider');
    expect(registerBlocker).toHaveBeenLastCalledWith(expect.any(Function));
    await user.click(screen.getByRole('tab', { name: 'Timeframes' }));
    expect(screen.queryByRole('form', { name: 'Add provider draft' })).not.toBeInTheDocument();
    await user.click(tab);
    expect(screen.getByRole('textbox', { name: 'Display name' })).toHaveValue('Unsubmitted provider');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Discard provider draft?' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('textbox', { name: 'Display name' })).toHaveValue('Unsubmitted provider');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Discard draft' }));
    expect(screen.queryByRole('form', { name: 'Add provider draft' })).not.toBeInTheDocument();
    expect(registerBlocker).toHaveBeenLastCalledWith(null);
  });

  it.each([
    ['staff', true],
    ['admin', false],
    ['admin', undefined],
  ] as const)('hides and does not load providers for %s with capability %s', (role, enabled) => {
    const request = stubSettingsRequests();
    renderWithClient(<SettingsPage role={role} aiProviderSettingsEnabled={enabled} />);
    expect(screen.queryByRole('tab', { name: 'AI Providers' })).not.toBeInTheDocument();
    expect(request.mock.calls.some(([path]) => path === providersPath)).toBe(false);
  });

  it('uses the server capability on a non-loopback host in production mode', async () => {
    const previousUrl = window.location.href;
    jsdom.reconfigure({ url: 'https://clinic.example.test/admin/settings' });
    vi.stubEnv('DEV', false);
    try {
      const request = stubSettingsRequests();
      const user = userEvent.setup();
      renderWithClient(<SettingsPage role="admin" aiProviderSettingsEnabled />);
      expect(request.mock.calls.some(([path]) => path === providersPath)).toBe(false);
      await user.click(screen.getByRole('tab', { name: 'AI Providers' }));
      await screen.findByText('No AI providers saved yet.');
      expect(request.mock.calls.some(([path]) => path === providersPath)).toBe(true);
    } finally {
      jsdom.reconfigure({ url: previousUrl });
    }
  });

  it('preserves draft metadata through same-identity suspension and handles the retained 401 once', async () => {
    const request = stubSettingsRequests();
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onExpired = vi.fn();
    const page = (suspended: boolean) => <QueryClientProvider client={client}>
      <AdminSessionSuspendedContext.Provider value={suspended}>
        <SettingsPage role="admin" aiProviderSettingsEnabled onExpired={onExpired} />
      </AdminSessionSuspendedContext.Provider>
    </QueryClientProvider>;
    const { rerender } = render(page(false));
    await user.click(screen.getByRole('tab', { name: 'AI Providers' }));
    await user.click(await screen.findByRole('button', { name: 'Add provider' }));
    await user.type(screen.getByRole('textbox', { name: 'Display name' }), 'Unsaved provider');
    await user.type(screen.getByLabelText('API credential'), 'synthetic-unsaved-credential');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog', { name: 'Discard provider draft?' })).toBeInTheDocument();
    request.mockResolvedValueOnce(Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['settings', 'ai-providers'] });
    });
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
    rerender(page(true));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('API credential')).not.toBeVisible();
    expect(screen.getByLabelText('API credential')).toHaveValue('');
    expect(screen.getByLabelText('API credential')).toBeDisabled();
    const requestsBeforeResume = request.mock.calls.length;
    rerender(page(false));
    expect(await screen.findByRole('textbox', { name: 'Display name' })).toHaveValue('Unsaved provider');
    expect(screen.getByLabelText('API credential')).toHaveValue('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(request.mock.calls.length).toBeGreaterThan(requestsBeforeResume);
  });
});
