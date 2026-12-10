import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advanceSessionGeneration } from '@/lib/session-generation';
import type { AIProviderSetting } from '../../types/ai-provider-settings.types';
import { AIProviderSettings } from './AIProviderSettings';

const providersPath = '/admin/api/settings/ai-providers';
const fixture: AIProviderSetting = {
  id: 'f1e3ef81-54b0-4518-b748-fc7badb4d89d',
  name: 'Clinic translation',
  protocol: 'openai_compatible',
  base_url: 'https://api.openai.com/v1',
  model: 'manual-model',
  no_key: false,
  credential_configured: true,
  active_revision: 2,
  revision: 4,
  disabled: false,
};

function apiResponse(data: unknown, status = 200) {
  return Response.json({ data }, { status });
}

function failure(status: number, fields?: Record<string, string>) {
  return Response.json({ error: { code: 'FAILED', message: 'Synthetic response', fields } }, { status });
}

function showSettings(handler: (path: string, init: RequestInit) => Response | Promise<Response>) {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const request = vi.fn(handler);
  vi.stubGlobal('fetch', request);
  const onExpired = vi.fn();
  const { unmount } = render(<QueryClientProvider client={client}><AIProviderSettings active onExpired={onExpired} /></QueryClientProvider>);
  return { client, onExpired, request, unmount, user };
}

beforeEach(() => {
  document.cookie = 'admin_csrf=synthetic-csrf; path=/';
});

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  document.cookie = 'admin_csrf=; Max-Age=0; path=/';
});

describe('AI provider settings', () => {
  it('shows loading and empty states and saves a redacted draft with same-origin CSRF transport', async () => {
    const secret = 'synthetic-provider-credential';
    let items: AIProviderSetting[] = [];
    const { client, request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse(items);
      items = [{ ...fixture, name: 'Synthetic provider', model: 'unlisted-model', active_revision: null, revision: 1 }];
      return apiResponse(items[0], 201);
    });

    expect(screen.getByRole('status')).toHaveTextContent('Loading AI providers');
    await screen.findByText('No AI providers saved yet.');
    await user.click(screen.getByRole('button', { name: 'Add provider' }));
    expect(screen.getByRole('textbox', { name: 'Display name' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'API base URL' })).toHaveValue(fixture.base_url);
    await user.type(screen.getByRole('textbox', { name: 'Display name' }), '\u00a0\uFEFFSynthetic provider\u00a0');
    await user.type(screen.getByRole('textbox', { name: 'Model ID' }), 'unlisted-model');
    const credential = screen.getByLabelText('API credential');
    expect(credential).toHaveAttribute('type', 'password');
    await user.type(credential, secret);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Synthetic provider' })).toBeInTheDocument();
    expect(screen.getByText('Configured')).toBeInTheDocument();
    expect(screen.getByText('No active revision')).toBeInTheDocument();
    expect(screen.queryByDisplayValue(secret)).not.toBeInTheDocument();

    const write = request.mock.calls.find(([, init]) => init.method === 'POST');
    expect(write?.[0]).toBe(providersPath);
    expect(write?.[1].credentials).toBe('same-origin');
    expect(write?.[1].headers).toBeInstanceOf(Headers);
    expect(new Headers(write?.[1].headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
    expect(JSON.parse(String(write?.[1].body))).toEqual({
      name: '\uFEFFSynthetic provider',
      protocol: 'openai_compatible',
      base_url: fixture.base_url,
      model: 'unlisted-model',
      credential: secret,
    });
    expect(JSON.stringify(client.getMutationCache().getAll().map(mutation => mutation.state))).not.toContain(secret);
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => [query.queryKey, query.state.data]))).not.toContain(secret);
    expect(JSON.stringify([...Object.entries(localStorage), ...Object.entries(sessionStorage)])).not.toContain(secret);
    expect(request.mock.calls.every(([path]) => path === providersPath)).toBe(true);
  });

  it.each([
    [404, 'AI provider settings are unavailable on this server.'],
    [403, 'Access denied. AI provider settings require an administrator session.'],
    [401, 'Access denied. AI provider settings require an administrator session.'],
  ])('distinguishes list status %i', async (status, label) => {
    const { onExpired, request } = showSettings(() => failure(status));
    expect(await screen.findByRole('alert')).toHaveTextContent(label);
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add provider' })).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(1);
    expect(onExpired).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  });

  it('can retry a failed provider list', async () => {
    const { request, user } = showSettings(() => failure(500));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load AI providers.');
    request.mockResolvedValueOnce(apiResponse([fixture]));
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: fixture.name })).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('omits an unchanged credential, warns on destination changes, and supports explicit keyless mode', async () => {
    let saved = fixture;
    const { request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse([saved]);
      saved = { ...saved, ...JSON.parse(String(init.body)), revision: saved.revision + 1 };
      return apiResponse(saved);
    });
    await user.click(await screen.findByRole('button', { name: `Edit draft for ${fixture.name}` }));
    expect(screen.getByText(/Draft revision 4 · Active revision 2/)).toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: 'Model ID' }));
    await user.type(screen.getByRole('textbox', { name: 'Model ID' }), 'other-model');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const retain = request.mock.calls.find(([, init]) => init.method === 'PUT');
    expect(new Headers(retain?.[1].headers).get('X-Expected-Revision')).toBe('4');
    expect(JSON.parse(String(retain?.[1].body))).toEqual({
      name: fixture.name,
      protocol: fixture.protocol,
      base_url: fixture.base_url,
      model: 'other-model',
    });

    await user.click(screen.getByRole('button', { name: `Edit draft for ${fixture.name}` }));
    const form = screen.getByRole('form', { name: 'Edit provider draft' });
    await user.type(within(form).getByLabelText('Replacement credential'), 'credential-for-former-origin');
    await user.selectOptions(within(form).getByRole('combobox', { name: 'Provider preset' }), 'custom');
    const baseUrl = within(form).getByRole('textbox', { name: 'API base URL' });
    const replacement = within(form).getByLabelText('Replacement credential');
    await user.type(baseUrl, 'https://old.example.com/v1');
    expect(replacement).toHaveValue('');
    await user.type(replacement, 'credential-for-custom-origin');
    fireEvent.change(baseUrl, { target: { value: 'https://old.example.com/v1/' } });
    expect(replacement).toHaveValue('credential-for-custom-origin');
    fireEvent.change(baseUrl, { target: { value: 'https://gateway.example.com/v1' } });
    expect(within(form).getByText(/The destination changed/)).toBeInTheDocument();
    expect(within(form).getByLabelText('Replacement credential')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(within(form).getByLabelText('Replacement credential')).toHaveAccessibleDescription(/Enter a new credential/);
    expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);

    await user.click(within(form).getByRole('checkbox', { name: 'Use keyless mode' }));
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    const confirmation = await screen.findByRole('dialog', { name: 'Remove the draft credential?' });
    expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
    await user.click(within(confirmation).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(within(form).getByRole('button', { name: 'Save draft' })).toHaveFocus());
    expect(request.mock.calls.filter(([, init]) => init.method === 'PUT')).toHaveLength(1);
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save keyless draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    expect(screen.getByText('gateway.example.com')).toBeInTheDocument();
    expect(screen.getByText('Keyless')).toBeInTheDocument();
    const [, keyless] = request.mock.calls.filter(([, init]) => init.method === 'PUT');
    expect(new Headers(keyless[1].headers).get('X-Expected-Revision')).toBe('5');
    expect(JSON.parse(String(keyless[1].body))).toEqual({
      name: fixture.name,
      protocol: fixture.protocol,
      base_url: 'https://gateway.example.com/v1',
      model: 'other-model',
      no_key: true,
    });
  });

  it('preserves input after API rejection and conflict until the admin reloads the latest saved revision', async () => {
    const secret = 'synthetic-rotation-secret';
    let saved = fixture;
    let writes = 0;
    const { client, request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse([saved]);
      writes++;
      if (writes === 1) return failure(400, { model: 'Invalid model', credential: secret });
      if (writes === 2) {
        saved = { ...saved, name: 'Updated elsewhere', revision: 5 };
        return failure(409);
      }
      return apiResponse({ ...saved, revision: 6 });
    });

    await user.click(await screen.findByRole('button', { name: `Edit draft for ${fixture.name}` }));
    const form = screen.getByRole('form', { name: 'Edit provider draft' });
    const name = within(form).getByRole('textbox', { name: 'Display name' });
    const replacement = within(form).getByLabelText('Replacement credential');
    await user.clear(name);
    await user.type(name, 'Unsaved changes');
    await user.type(replacement, secret);
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent('The server rejected this draft.');
    expect(within(form).getByRole('textbox', { name: 'Model ID' })).toHaveAccessibleDescription('Check this value.');
    expect(name).toHaveValue('Unsaved changes');
    expect(replacement).toHaveValue(secret);
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
    expect(JSON.stringify(client.getMutationCache().getAll().map(mutation => mutation.state))).not.toContain(secret);

    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('Your draft is preserved');
    expect(within(form).getByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(replacement).toHaveValue(secret);
    expect(name).toHaveValue('Unsaved changes');
    expect(request.mock.calls.filter(([, init]) => init.method === 'GET')).toHaveLength(1);

    await user.click(within(form).getByRole('button', { name: 'Discard draft and reload' }));
    expect(await within(form).findByText('Latest saved values loaded.')).toBeInTheDocument();
    expect(name).toHaveValue('Updated elsewhere');
    await waitFor(() => expect(name).toHaveFocus());
    expect(replacement).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Draft saved.')).toBeInTheDocument();
    const revisions = request.mock.calls
      .filter(([, init]) => init.method === 'PUT')
      .map(([, init]) => new Headers(init.headers).get('X-Expected-Revision'));
    expect(revisions).toEqual(['4', '4', '5']);
  });

  it.each([
    ['Clear credential', 'POST', '/clear-credential', 'Credential cleared.'],
    ['Disable', 'POST', '/disable', 'Provider disabled.'],
    ['Delete', 'DELETE', '', 'Provider deleted.'],
  ])('confirms %s with keyboard focus and sends the reviewed revision', async (label, method, suffix, result) => {
    let items = [fixture];
    const { request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse(items);
      if (method === 'DELETE') {
        items = [];
        return new Response(null, { status: 204 });
      }
      items = [{ ...fixture, revision: 5, active_revision: suffix === '/disable' ? fixture.active_revision : null,
        credential_configured: suffix === '/disable', disabled: suffix === '/disable' }];
      return apiResponse(items[0]);
    });

    const trigger = await screen.findByRole('button', { name: `${label} for ${fixture.name}` });
    trigger.focus();
    await user.keyboard('{Enter}');
    let dialog = screen.getByRole('dialog', { name: `${label}?` });
    expect(within(dialog).getByText(/Revision 4/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(request.mock.calls.filter(([, init]) => init.method !== 'GET')).toHaveLength(0);

    await user.keyboard('{Enter}');
    dialog = screen.getByRole('dialog', { name: `${label}?` });
    await user.tab();
    expect(within(dialog).getByRole('button', { name: label })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(result)).toBeInTheDocument();
    if (suffix === '/disable') expect(screen.getByText('Active revision 2 (unavailable)')).toBeInTheDocument();
    const action = request.mock.calls.find(([, init]) => init.method !== 'GET');
    expect(action?.[0]).toBe(`${providersPath}/${fixture.id}${suffix}`);
    expect(action?.[1]).toMatchObject({ method, credentials: 'same-origin' });
    expect(action?.[1].body).toBeUndefined();
    expect(new Headers(action?.[1].headers).get('X-Expected-Revision')).toBe('4');
  });

  it('requires a fresh confirmation if the reviewed action revision conflicts', async () => {
    let saved = fixture;
    const { request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse([saved]);
      saved = { ...fixture, revision: 5 };
      return failure(409);
    });
    await user.click(await screen.findByRole('button', { name: `Disable for ${fixture.name}` }));
    const dialog = screen.getByRole('dialog', { name: 'Disable?' });
    await user.click(within(dialog).getByRole('button', { name: 'Disable' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The saved connection changed or was removed.');
    expect(within(dialog).queryByRole('button', { name: 'Disable' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reload providers' }));
    expect(await screen.findByText('Revision 5')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: `Disable for ${fixture.name}` }));
    expect(within(screen.getByRole('dialog')).getByText(/Revision 5/)).toBeInTheDocument();
    expect(request.mock.calls.filter(([, init]) => init.method !== 'GET')).toHaveLength(1);
  });

  it('keeps form input visible if a missing draft reload finds the entire provider API unavailable', async () => {
    let available = true;
    const { user } = showSettings((_path, init) => {
      if (init.method === 'PUT') available = false;
      return available ? apiResponse([fixture]) : failure(404);
    });
    await user.click(await screen.findByRole('button', { name: `Edit draft for ${fixture.name}` }));
    const name = screen.getByRole('textbox', { name: 'Display name' });
    await user.clear(name);
    await user.type(name, 'Unsaved provider');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText(/provider settings may be unavailable/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard draft and reload' }));
    expect(await screen.findByText(/Your form values are still here/)).toBeInTheDocument();
    expect(name).toBeVisible();
    expect(name).toHaveValue('Unsaved provider');
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('announces a paused initial list and attempts a confirmed offline action immediately', async () => {
    onlineManager.setOnline(false);
    const { request, user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse([fixture]);
      return Promise.reject(new TypeError('Offline'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for a network connection');
    expect(request).not.toHaveBeenCalled();
    act(() => onlineManager.setOnline(true));
    await user.click(await screen.findByRole('button', { name: `Delete for ${fixture.name}` }));
    act(() => onlineManager.setOnline(false));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update the provider.');
    expect(request.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(1);
    await act(async () => onlineManager.setOnline(true));
    expect(request.mock.calls.filter(([, init]) => init.method === 'DELETE')).toHaveLength(1);
  });

  it('skips late action cache writes after the admin identity changes', async () => {
    let respond: (response: Response) => void = () => {};
    const actionResponse = new Promise<Response>(resolve => { respond = resolve; });
    const { client, request, unmount, user } = showSettings((_path, init) =>
      init.method === 'GET' ? apiResponse([fixture]) : actionResponse);
    await user.click(await screen.findByRole('button', { name: `Disable for ${fixture.name}` }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Disable' }));
    await waitFor(() => expect(request.mock.calls.some(([, init]) => init.method === 'POST')).toBe(true));
    const mutation = client.getMutationCache().getAll()[0];
    unmount();
    advanceSessionGeneration();
    client.clear();
    respond(apiResponse({ ...fixture, disabled: true, revision: 5 }));
    await waitFor(() => expect(mutation.state.status).toBe('success'));
    expect(client.getQueryData(['settings', 'ai-providers'])).toBeUndefined();
  });
});

describe('compatible provider verification', () => {
  it('asks before sending a synthetic cue, then separately activates the tested revision', async () => {
    let item = { ...fixture };
    const { user, request } = showSettings((path, init) => {
      if (init.method === 'GET') return apiResponse([item]);
      if (path.endsWith('/test')) {
        item = { ...item, verification_state: 'verified' };
        return apiResponse(item);
      }
      if (path.endsWith('/activate')) {
        item = { ...item, revision: 5, active_revision: 5 };
        return apiResponse(item);
      }
      throw new Error('Unexpected route');
    });
    await user.click(await screen.findByRole('button', { name: 'Test connection for Clinic translation' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('synthetic Turkish subtitle cue');
    expect(dialog).toHaveTextContent('may incur provider charges');
    expect(request.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Connection verified.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Activate verified revision for Clinic translation' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Activate verified revision' }));
    expect(await screen.findByText('Active revision 5')).toBeInTheDocument();
    const writes = request.mock.calls.filter(([, options]) => options.method === 'POST');
    expect(writes.map(([path]) => path.split('/').at(-1))).toEqual(['test', 'activate']);
    for (const [, options] of writes) {
      expect(new Headers(options.headers).get('X-Expected-Revision')).toBe('4');
      expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
      expect(options.body).toBeUndefined();
    }
  });

  it('shows a redacted verification failure while preserving the active revision', async () => {
    let item = { ...fixture };
    const { user } = showSettings((_path, init) => {
      if (init.method === 'GET') return apiResponse([item]);
      item = { ...item, verification_state: 'failed', verification_code: 'model_unavailable' };
      return apiResponse(item);
    });
    await user.click(await screen.findByRole('button', { name: 'Test connection for Clinic translation' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/check the exact model id/i)).toBeInTheDocument();
    expect(screen.getByText('Active revision 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /activate verified revision/i })).not.toBeInTheDocument();
  });

  it('waits for a test started elsewhere and refreshes the result', async () => {
    let item: AIProviderSetting = { ...fixture, verification_state: 'pending' };
    const { request } = showSettings(() => apiResponse([item]));
    const test = await screen.findByRole('button', { name: 'Test connection for Clinic translation' });
    expect(test).toBeDisabled();
    item = { ...item, verification_state: 'verified' };

    expect(await screen.findByRole('button', { name: 'Activate verified revision for Clinic translation' }, { timeout: 5000 })).toBeEnabled();
    expect(request.mock.calls.every(([, options]) => options.method === 'GET')).toBe(true);
  });

  it('discovers exact model IDs for a saved provider and keeps manual entry available', async () => {
    const { user, request } = showSettings((_path, init) => init.method === 'GET'
      ? apiResponse([fixture]) : apiResponse(['fixture/model-v2']));
    await user.click(await screen.findByRole('button', { name: 'Edit draft for Clinic translation' }));
    await user.click(screen.getByRole('button', { name: 'Discover models' }));
    await user.selectOptions(await screen.findByLabelText('Discovered models'), 'fixture/model-v2');
    const model = screen.getByRole('textbox', { name: 'Model ID' });
    expect(model).toHaveValue('fixture/model-v2');
    await user.clear(model);
    await user.type(model, 'manual-fallback');
    expect(model).toHaveValue('manual-fallback');
    const discovery = request.mock.calls.find(([path]) => path.endsWith('/models'));
    expect(new Headers(discovery?.[1].headers).get('X-Expected-Revision')).toBe('4');
    expect(discovery?.[1].body).toBeUndefined();
  });

  it('keeps manual entry when the saved endpoint lacks a catalog', async () => {
    const { user } = showSettings((_path, init) => init.method === 'GET'
      ? apiResponse([fixture])
      : Response.json({ error: { code: 'AI_PROVIDER_CATALOG_UNAVAILABLE' } }, { status: 422 }));
    await user.click(await screen.findByRole('button', { name: 'Edit draft for Clinic translation' }));
    await user.click(screen.getByRole('button', { name: 'Discover models' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the exact model ID manually');
    expect(screen.getByRole('textbox', { name: 'Model ID' })).toBeEnabled();
  });
});

describe('native provider verification', () => {
  it.each([
    ['anthropic_messages', 'https://api.anthropic.com/v1', 'claude-fixture'],
    ['gemini_generate_content', 'https://generativelanguage.googleapis.com/v1beta', 'models/gemini-fixture'],
  ] as const)('discovers, tests and activates a draft using %s', async (protocol, base_url, model) => {
    let item: AIProviderSetting = { ...fixture, protocol, base_url, model, verification_state: 'stale' };
    const { user, request } = showSettings((path, init) => {
      if (init.method === 'GET') return apiResponse([item]);
      if (path.endsWith('/models')) return apiResponse([model]);
      if (path.endsWith('/test')) {
        item = { ...item, verification_state: 'verified' };
        return apiResponse({ ...item, verification_usage: { input_tokens: 0, output_tokens: 7 } });
      }
      if (path.endsWith('/activate')) {
        item = { ...item, revision: 5, active_revision: 5 };
        return apiResponse(item);
      }
      throw new Error('Unexpected request');
    });

    await user.click(await screen.findByRole('button', { name: 'Edit draft for Clinic translation' }));
    await user.click(screen.getByRole('button', { name: 'Discover models' }));
    expect(await screen.findByRole('option', { name: model })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Model ID' })).toHaveValue(model);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Test connection for Clinic translation' }));
    const consent = screen.getByRole('dialog');
    expect(consent).toHaveTextContent('synthetic Turkish subtitle cue');
    expect(request.mock.calls.some(([path]) => path.endsWith('/test'))).toBe(false);
    await user.click(within(consent).getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText(/Provider-reported tokens.*Input 0.*Output 7/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Activate verified revision for Clinic translation' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Activate verified revision' }));
    expect(await screen.findByText('Active revision 5')).toBeInTheDocument();
    for (const [, options] of request.mock.calls.filter(([, options]) => options.method === 'POST')) {
      expect(new Headers(options.headers).get('X-Expected-Revision')).toBe('4');
      expect(options.body).toBeUndefined();
    }
  });
});
