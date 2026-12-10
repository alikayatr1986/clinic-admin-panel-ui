import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExperimentalSubtitlePanel } from './ExperimentalSubtitlePanel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.cookie = 'admin_csrf=; max-age=0; path=/';
});

it('requires consent per revision-bound request and keeps review cues if regeneration fails', async () => {
  document.cookie = 'admin_csrf=synthetic-csrf; path=/';
  let revision = 3;
  let failJob = false;
  const request = vi.fn((input: string) => {
    if (input === '/admin/api/studio/ai-providers') {
      return Response.json({ data: [{
        id: 'provider-1', revision, name: 'Saved test', protocol: 'openai_compatible',
        base_url: 'https://provider.example/v1', model: 'fixture-model',
      }] });
    }
    const event = failJob ? { error: 'Provider failed' } : { cues: [{
      id: 'cue-1', tr: 'Merhaba', en: 'Hello', start_ms: 500, end_ms: 1000,
    }] };
    return new Response(JSON.stringify(event) + '\n');
  });
  vi.stubGlobal('fetch', request);
  const onApply = vi.fn(() => true);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <ExperimentalSubtitlePanel file={new File(['fixture'], 'test.mp4')} onSeek={vi.fn()} onApply={onApply} />
  </QueryClientProvider>);
  const user = userEvent.setup();
  const generate = screen.getByRole('button', { name: 'Generate English subtitles' });
  const consent = screen.getByRole('checkbox', { name: /authorize sending/i });
  const provider = screen.getByRole('combobox', { name: 'Translation provider' });
  await screen.findByRole('option', { name: 'Saved test · fixture-model' });
  await user.type(screen.getByLabelText('Local session token'), 'synthetic-token');
  expect(generate).toBeDisabled();
  expect(consent).toBeDisabled();
  await user.selectOptions(provider, 'provider-1:3');
  expect(screen.getByText(/transcript destination: https:\/\/provider.example/i)).toBeVisible();
  await user.click(consent);
  await user.click(generate);
  expect(await screen.findByDisplayValue('Hello')).toBeVisible();
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('connection_id=provider-1&revision=3'),
    expect.objectContaining({
      credentials: 'same-origin',
      redirect: 'error',
      headers: expect.objectContaining({ 'X-Studio-Consent': '1', 'X-CSRF-Token': 'synthetic-csrf' }),
    }),
  );
  expect(consent).not.toBeChecked();
  const regenerate = screen.getByRole('button', { name: 'Regenerate translation' });
  expect(regenerate).toBeDisabled();
  failJob = true;
  await user.click(consent);
  await user.click(regenerate);
  expect(await screen.findByRole('alert')).toHaveTextContent('Provider failed');
  expect(screen.getByDisplayValue('Hello')).toBeVisible();

  revision = 4;
  await user.click(screen.getByRole('button', { name: 'Refresh providers' }));
  expect(await screen.findByText(/selected revision is unavailable/i)).toBeVisible();
  expect(provider).toHaveValue('');
  await user.click(screen.getByRole('button', { name: 'Approve and apply subtitles' }));
  expect(onApply).toHaveBeenCalledWith([expect.objectContaining({ id: 'cue-1', start_ms: 500, end_ms: 1000 })]);
});

it('only dispatches legacy mode after an explicit provider, model, and consent choice', async () => {
  document.cookie = 'admin_csrf=synthetic-csrf; path=/';
  const request = vi.fn((input: string) => input === '/admin/api/studio/ai-providers'
    ? new Response('{}', { status: 404 })
    : new Response('{"error":"Legacy fixture stopped"}\n'));
  vi.stubGlobal('fetch', request);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <ExperimentalSubtitlePanel file={new File(['fixture'], 'test.mp4')} onSeek={vi.fn()} onApply={vi.fn()} />
  </QueryClientProvider>);
  const user = userEvent.setup();
  await screen.findByText('Saved provider connections are unavailable for this launch.');
  const generate = screen.getByRole('button', { name: 'Generate English subtitles' });
  await user.type(screen.getByLabelText('Local session token'), 'synthetic-token');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Translation provider' }), 'legacy');
  expect(generate).toBeDisabled();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Legacy translation model' }), 'gpt-6-luna');
  expect(screen.getByText(/transcript destination: freemodel/i)).toBeVisible();
  expect(generate).toBeDisabled();
  await user.click(screen.getByRole('checkbox', { name: /authorize sending/i }));
  await user.click(generate);
  expect(await screen.findByText('Legacy fixture stopped')).toBeVisible();
  expect(request).toHaveBeenCalledWith(
    expect.stringContaining('provider=legacy&model=gpt-6-luna'), expect.anything(),
  );
});
