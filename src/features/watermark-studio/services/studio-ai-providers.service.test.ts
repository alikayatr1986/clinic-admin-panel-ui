import { afterEach, expect, it, vi } from 'vitest';
import type { StudioTranslationRequest } from '../types/production-subtitles.types';
import { studioTranslationBatches, studioTranslationResults } from '../utils/production-subtitles.utils';
import { translateStudioCues } from './studio-ai-providers.service';

const source = Array.from({ length: 6 }, (_, index) => ({
  id: `source-${index}`, text: 'Merhaba.', startMs: 1000 * index, endMs: 1000 * index + 500,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  document.cookie = 'admin_csrf=; max-age=0; path=/';
});

it('limits batches and rejects missing, duplicate, or unrelated provider results', () => {
  expect(studioTranslationBatches(source).map((batch) => batch.length)).toEqual([5, 1]);
  expect(studioTranslationBatches(source.map((cue) => ({ ...cue, text: 'ş'.repeat(1600) }))).map((batch) => batch.length)).toEqual([2, 2, 2]);
  expect(() => studioTranslationResults([{ id: 'wrong', translation: 'Unrelated' }], ['source-0'])).toThrow();
  expect(() => studioTranslationResults([{ id: 'source-0', translation: 'Hello' }, { id: 'source-0', translation: 'Hello' }], ['source-0', 'source-1'])).toThrow();
});

it('discards a late reply on cancellation and skips subsequent batches', async () => {
  document.cookie = 'admin_csrf=synthetic-csrf; path=/';
  const controller = new AbortController();
  const fetch = vi.fn(async () => {
    controller.abort();
    return Response.json({ data: source.slice(0, 5).map((cue) => ({ id: cue.id, translation: 'Hello.' })) });
  });
  vi.stubGlobal('fetch', fetch);

  const input: StudioTranslationRequest = {
    source, provider: { id: 'fixture', revision: 2, base_url: 'https://example.com/v1', name: 'Saved', model: 'test', protocol: 'openai_compatible' },
    clipDurationMs: 7000, confirmedAt: new Date().toISOString(), signal: controller.signal,
  };
  await expect(translateStudioCues(input)).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledOnce();
});
