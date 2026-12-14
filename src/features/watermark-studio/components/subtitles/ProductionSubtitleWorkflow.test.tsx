import { useState } from 'react';
import type { ProductionSubtitleDraft } from '../../types/production-subtitles.types';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { MediaItem, StudioAIProvider } from '../../types/watermark-studio.types';
import { studioProviderKey } from '../../utils/production-subtitles.utils';
import { ProductionSubtitleWorkflow } from './ProductionSubtitleWorkflow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
  document.cookie = 'admin_csrf=; max-age=0; path=/';
});

it('authorizes the exact saved revision, edits and retries one cue, and applies only explicit reviews', async () => {
  const provider: StudioAIProvider = {
    id: 'fixture', revision: 3, name: 'Saved fixture', model: 'fixture-model',
    protocol: 'openai_compatible', base_url: 'https://provider.example/v1',
  };
  const video: MediaItem = {
    id: 'video', kind: 'video', file: new File(['synthetic'], 'test.mp4'),
    url: 'blob:synthetic', element: document.createElement('video'), duration: 5, width: 640, height: 360,
  };
  vi.stubGlobal('isSecureContext', true);
  let noSpeech = false;
  let delayRecognition = false;
  let completeRecognition: (() => void) | undefined;
  let checkingProviders = false;
  vi.stubGlobal('Worker', class {
    onmessage?: (message: MessageEvent) => void;
    postMessage() {
      const complete = () => this.onmessage?.(new MessageEvent('message', { data: { chunks: noSpeech ? [] : [
        { timestamp: [0.5, 1], text: 'Merhaba.' },
        { timestamp: [1.25, 2], text: 'Teşekkürler.' },
      ] } }));
      if (delayRecognition) completeRecognition = complete;
      else queueMicrotask(complete);
    }
    terminate() {}
  });
  const request = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ data: [
      { id: 'source-2', translation: 'Thanks.' }, { id: 'source-1', translation: 'Hello.' },
    ] }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: 'source-1', translation: 'Good day.' }] }))
    .mockRejectedValueOnce(new TypeError('Fixture offline'))
    .mockResolvedValueOnce(Response.json({ error: { code: 'CONFLICT' } }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
  vi.stubGlobal('fetch', request);
  document.cookie = 'admin_csrf=synthetic-csrf; path=/';

  const onApply = vi.fn(() => true);
  const refreshProviders = vi.fn();
  const onExpired = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Fixture() {
    const [draft, updateDraft] = useState<ProductionSubtitleDraft>({ source: null, review: [] });
    return <ProductionSubtitleWorkflow
      recognitionEnabled
      draft={draft}
      updateDraft={updateDraft}
      video={video}
      providers={[provider]}
      transcriptionProviders={[]}
      checkingProviders={checkingProviders}
      checkingTranscriptionProviders={false}
      suspended={false}
      onSeek={vi.fn()}
      onApply={onApply}
      refreshProviders={refreshProviders}
      onExpired={onExpired}
    />;
  }
  const view = () => <QueryClientProvider client={client}><Fixture /></QueryClientProvider>;
  const { rerender } = render(view());
  const user = userEvent.setup();
  const generate = screen.getByRole('button', { name: 'Recognize Turkish speech' });
  expect(generate).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Translate Turkish cues' })).toBeDisabled();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Translation model' }), studioProviderKey(provider));
  await user.click(generate);
  await screen.findByDisplayValue('Merhaba.');
  await user.click(screen.getByRole('button', { name: 'Translate Turkish cues' }));
  const authorize = async (label: string) => {
    const dialog = await screen.findByRole('dialog', { name: label });
    expect(within(dialog).getByText(provider.base_url)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Authorize and send' }));
  };
  expect(request).not.toHaveBeenCalled();
  await authorize('Authorize translation');
  await screen.findByDisplayValue('Hello.');
  expect(onApply).not.toHaveBeenCalled();
  const [path, init] = request.mock.calls[0];
  const body = JSON.parse(String(init.body));
  expect(path).toBe('/admin/api/studio/production/ai-providers/fixture/translate');
  expect(init.redirect).toBe('error');
  expect(new Headers(init.headers).get('X-Expected-Revision')).toBe('3');
  expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('synthetic-csrf');
  expect(body).toEqual({
    clip_duration_ms: 5000,
    consent: { accepted: true, id: expect.any(String), destination: provider.base_url, confirmed_at: expect.any(String) },
    cues: [{ id: 'source-1', text: 'Merhaba.' }, { id: 'source-2', text: 'Teşekkürler.' }],
  });

  await user.click(screen.getByRole('button', { name: 'Retry cue 1' }));
  expect(request).toHaveBeenCalledTimes(1);
  await authorize('Authorize cue retry');
  await screen.findByDisplayValue('Good day.');
  expect(screen.getByDisplayValue('Thanks.')).toBeVisible();
  const retryBody = JSON.parse(String(request.mock.calls[1][1].body));
  expect(retryBody.cues).toEqual([body.cues[0]]);
  expect(retryBody.consent.id).not.toBe(body.consent.id);

  const firstEnglish = screen.getByDisplayValue('Good day.');
  await user.clear(firstEnglish);
  await user.type(firstEnglish, 'Good morning.');
  await user.click(screen.getByRole('button', { name: 'Apply reviewed subtitles' }));
  expect(onApply).toHaveBeenCalledWith([
    expect.objectContaining({ id: 'source-1', start_ms: 500, end_ms: 1000, en: 'Good morning.' }),
    expect.objectContaining({ id: 'source-2', start_ms: 1250, end_ms: 2000, en: 'Thanks.' }),
  ]);

  onlineManager.setOnline(false);
  await user.click(screen.getByRole('button', { name: 'Retry cue 1' }));
  await authorize('Authorize cue retry');
  expect(await screen.findByRole('alert')).toHaveTextContent('The request did not complete');
  expect(request).toHaveBeenCalledTimes(3);
  onlineManager.setOnline(true);

  await user.click(screen.getByRole('button', { name: 'Retry cue 1' }));
  await authorize('Authorize cue retry');
  expect(await screen.findByRole('alert')).toHaveTextContent('selected connection is unavailable or changed');
  expect(screen.getByDisplayValue('Good morning.')).toBeVisible();
  expect(refreshProviders).toHaveBeenCalledOnce();
  expect(onApply).toHaveBeenCalledOnce();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Translation model' }), studioProviderKey(provider));
  await user.click(screen.getByRole('button', { name: 'Retry cue 1' }));
  await authorize('Authorize cue retry');
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again');
  expect(onExpired).toHaveBeenCalledOnce();
  const firstTurkish = screen.getByDisplayValue('Merhaba.');
  await user.type(firstTurkish, ' Günaydın.');
  expect(screen.getByRole('button', { name: 'Apply reviewed subtitles' })).toBeDisabled();
  expect(screen.getByText('Turkish cues changed. Translate the updated cues before applying this draft.')).toBeVisible();

  noSpeech = true;
  await user.click(generate);
  expect(await screen.findByText('No Turkish speech cues were found.')).toBeVisible();
  expect(screen.queryByRole('dialog', { name: 'Authorize translation' })).not.toBeInTheDocument();
  expect(screen.getByDisplayValue('Good morning.')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(5);

  noSpeech = false;
  delayRecognition = true;
  await user.click(generate);
  expect(await screen.findByRole('button', { name: 'Cancel recognition' })).toBeVisible();
  checkingProviders = true;
  rerender(view());
  expect(completeRecognition).toBeDefined();
  completeRecognition?.();
  expect(await screen.findByText('Turkish cues are ready for review.')).toBeVisible();
  expect(screen.queryByRole('dialog', { name: 'Authorize translation' })).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(5);

});

it('cancels a local SRT read on session suspension and discards the late result', async () => {
  const video: MediaItem = {
    id: 'video', kind: 'video', file: new File(['synthetic'], 'test.mp4'),
    url: 'blob:synthetic', element: document.createElement('video'), duration: 43, width: 640, height: 360,
  };
  const draft: ProductionSubtitleDraft = { source: null, review: [] };
  const updateDraft = vi.fn();
  const client = new QueryClient();
  const view = (suspended: boolean, duration = video.duration) => (
    <QueryClientProvider client={client}>
      <ProductionSubtitleWorkflow video={{ ...video, duration }} providers={[]} transcriptionProviders={[]} checkingTranscriptionProviders={false} checkingProviders={false}
        suspended={suspended} onSeek={vi.fn()} onApply={vi.fn()} refreshProviders={vi.fn()}
        draft={draft} updateDraft={updateDraft} />
    </QueryClientProvider>
  );
  const { rerender } = render(view(false));
  const file = new File(['fixture'], 'turkish.srt', { type: 'application/x-subrip' });
  let finish!: (bytes: ArrayBuffer) => void;
  Object.defineProperty(file, 'arrayBuffer', {
    value: () => new Promise<ArrayBuffer>((resolve) => { finish = resolve; }),
  });
  const input = screen.getByLabelText('Import Turkish SRT for translation');
  expect(input).toBeEnabled();
  await userEvent.upload(input, file);
  expect(await screen.findByText('Reading Turkish subtitles…')).toBeVisible();
  rerender(view(true));
  expect(await screen.findByText('Import canceled when the session was suspended.')).toBeVisible();
  finish(new TextEncoder().encode('1\n00:00:00,000 --> 00:00:01,000\nMerhaba.\n').buffer);
  rerender(view(false));
  await waitFor(() => expect(input).toBeEnabled());
  expect(updateDraft).not.toHaveBeenCalled();

  rerender(view(false, 120));
  expect(input).toBeEnabled();
  rerender(view(false, 120.001));
  expect(input).toBeDisabled();
});
