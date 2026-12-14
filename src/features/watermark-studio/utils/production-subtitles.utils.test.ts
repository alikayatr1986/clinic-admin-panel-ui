import { expect, it } from 'vitest';
import { parseStudioTranscriptionCues, studioTranscriptionErrorMessage } from './production-subtitles.utils';

it('parses valid sequential transcription cues and trims recognized text', () => {
  expect(parseStudioTranscriptionCues([
    { id: 'source-1', start_ms: 10, end_ms: 800, text: ' Merhaba. ' },
    { id: 'source-2', start_ms: 900, end_ms: 1200, text: 'Teşekkürler.' },
  ], 1200)).toEqual([
    { id: 'source-1', startMs: 10, endMs: 800, text: 'Merhaba.' },
    { id: 'source-2', startMs: 900, endMs: 1200, text: 'Teşekkürler.' },
  ]);
});

it('rejects cues that overlap, exceed the duration, or exceed the translation text limit', () => {
  const valid = { id: 'source-1', start_ms: 0, end_ms: 100, text: 'Merhaba.' };
  expect(() => parseStudioTranscriptionCues([{ ...valid, end_ms: 101 }], 100)).toThrow();
  expect(() => parseStudioTranscriptionCues([
    valid,
    { id: 'source-2', start_ms: 50, end_ms: 90, text: 'Overlap.' },
  ], 100)).toThrow();
  expect(() => parseStudioTranscriptionCues([{ ...valid, text: 'x'.repeat(1601) }], 100)).toThrow();
});

it('explains common provider errors in the Studio workflow', () => {
  expect(studioTranscriptionErrorMessage('AI_PROVIDER_NO_SPEECH', 502)).toContain('No Turkish speech');
  expect(studioTranscriptionErrorMessage('AI_PROVIDER_TIMEOUT', 504)).toContain('timed out');
  expect(studioTranscriptionErrorMessage('REQUEST_FAILED', 429)).toContain('request limit');
});
