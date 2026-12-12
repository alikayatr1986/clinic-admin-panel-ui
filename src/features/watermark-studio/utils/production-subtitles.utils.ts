import type { StudioCueTranslation } from '../types/production-subtitles.types';
import type { StudioAIProvider, SubtitleCue } from '../types/watermark-studio.types';

export const STUDIO_TRANSLATION_MAX_SECONDS = 120;

export function studioProviderKey(provider: StudioAIProvider) {
  return JSON.stringify([provider.id, provider.revision, provider.base_url, provider.model]);
}

export function studioTranslationBatches(source: readonly SubtitleCue[]) {
  const encoder = new TextEncoder();
  const ids = new Set(source.map(({ id }) => id));
  if (source.length < 1 || ids.size !== source.length) throw new Error('Review the Turkish cue text before translating.');

  const batches: { id: string; text: string }[][] = [];
  let batch: { id: string; text: string }[] = [];
  let bytes = 0;
  let jsonBytes = 2;
  for (const [index, { id, text }] of source.entries()) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id) || !text.trim() ||
        Array.from(text).length > 1600 || /[\p{Cc}]/u.test(text.replace(/[\t\n\r]/g, '')) || text.includes('\uFFFD')) {
      throw new Error(`Turkish cue ${index + 1} needs plain text between 1 and 1,600 characters.`);
    }
    const cue = { id, text };
    const cueBytes = encoder.encode(text).length;
    const cueJSONBytes = encoder.encode(JSON.stringify(cue)).length + 1;
    if (batch.length === 5 || bytes + cueBytes > 8000 || jsonBytes + cueJSONBytes > 12000) {
      batches.push(batch);
      batch = [];
      bytes = 0;
      jsonBytes = 2;
    }
    batch.push(cue);
    bytes += cueBytes;
    jsonBytes += cueJSONBytes;
  }
  batches.push(batch);
  if (batches.length > 10) throw new Error('Use a shorter clip or combine Turkish cues to fit the translation budget.');
  return batches;
}

export function studioTranslationResults(result: unknown, ids: readonly string[]): StudioCueTranslation[] {
  const invalid = 'The provider returned an invalid translation. The current subtitle track was kept.';
  if (!Array.isArray(result) || result.length !== ids.length) throw new Error(invalid);
  const expected = new Set(ids);
  return result.map((row) => {
    if (!row || typeof row.id !== 'string' || !expected.delete(row.id) ||
        typeof row.translation !== 'string' || !row.translation.trim() ||
        Array.from(row.translation).length > 1600 ||
        /[\p{Cc}]/u.test(row.translation) || row.translation.includes('-->') || row.translation.includes('\uFFFD')) {
      throw new Error(invalid);
    }
    return { id: row.id, translation: row.translation.trim() };
  });
}
