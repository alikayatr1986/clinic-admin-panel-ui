import type { StudioCueTranslation } from '../types/production-subtitles.types';
import type { StudioAIProvider, SubtitleCue } from '../types/watermark-studio.types';

export const STUDIO_TRANSLATION_MAX_SECONDS = 120;
export const STUDIO_TRANSCRIPTION_MAX_SECONDS = 120;
export const STUDIO_TRANSCRIPTION_MAX_BYTES = 64 * 1024 * 1024;

export function parseStudioTranscriptionCues(value: unknown, durationMs: number): SubtitleCue[] {
  if (!Array.isArray(value) || value.length > 100 || !Number.isSafeInteger(durationMs) || durationMs <= 0) {
    throw new Error('The transcription provider returned invalid timed cues.');
  }
  let previousEnd = 0;
  return value.map((row, index) => {
    if (!row || typeof row !== 'object') throw new Error('The transcription provider returned invalid timed cues.');
    const cue = row as { id?: unknown; start_ms?: unknown; end_ms?: unknown; text?: unknown };
    if (cue.id !== `source-${index + 1}` || !Number.isSafeInteger(cue.start_ms) || !Number.isSafeInteger(cue.end_ms) ||
        (cue.start_ms as number) < previousEnd || (cue.end_ms as number) <= (cue.start_ms as number) ||
        (cue.end_ms as number) > durationMs || typeof cue.text !== 'string' || !cue.text.trim() || Array.from(cue.text).length > 1600) {
      throw new Error('The transcription provider returned invalid timed cues.');
    }
    previousEnd = cue.end_ms as number;
    return { id: cue.id as string, startMs: cue.start_ms as number, endMs: cue.end_ms as number, text: cue.text.trim() };
  });
}

export function studioTranscriptionErrorMessage(code: string, status: number): string {
  switch (code.toLowerCase().replace(/^ai_provider_/, '')) {
    case 'no_speech': return 'No Turkish speech was found in the video.';
    case 'timeout': return 'Speech recognition timed out. Try again with a shorter or smaller video.';
    case 'unauthorized': return 'The speech provider rejected its saved credential. Update and retest it in Settings.';
    case 'rate_limited': return 'The speech provider rate limited this request. Wait and try again.';
    case 'destination_blocked': return 'The speech provider destination is not allowed by the server configuration.';
    case 'incompatible_response': return 'The speech provider returned invalid timed cues. Try again or use the local recognition option.';
    case 'provider_unavailable': return 'The speech provider is unavailable. Try again shortly.';
    default:
      if (status === 401 || status === 403) return 'Your admin session or permission expired. Sign in again.';
      if (status === 409) return 'The speech connection changed. Refresh saved models and choose it again.';
      if (status === 413) return 'This video exceeds the server upload limit.';
      if (status === 429) return 'The shared Studio AI request limit has been reached. Try again later.';
      if (status === 504) return 'Speech recognition timed out. Try again with a shorter or smaller video.';
      return 'Speech recognition could not be completed. Your current subtitles were kept.';
  }
}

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
