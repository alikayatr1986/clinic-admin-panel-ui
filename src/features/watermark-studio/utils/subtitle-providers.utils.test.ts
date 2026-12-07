import { describe, expect, it } from 'vitest';
import { LocalAiProvider, ManualSrtProvider, toSubtitleSegments } from './subtitle-providers.utils';
import { cuesToDrafts, serializeSrt, validateCueDrafts } from './srt.utils';

const fixture = new File([
  '\uFEFF1\r\n00:00:02,500 --> 00:00:03,500\r\nİstanbul �\r\nSecond line\r\n',
], 'captions.srt');

describe('subtitle providers', () => {
  it('imports UTF-8 locally and keeps normalized metadata through an edit and SRT round trip', async () => {
    const { segments } = await ManualSrtProvider.getSubtitles({ file: fixture, durationMs: 8000 });
    expect(segments).toMatchObject([{
      startMs: 2500,
      endMs: 3500,
      text: 'İstanbul �\nSecond line',
      sourceText: null,
      sourceLanguage: null,
      targetLanguage: 'en',
      provider: { id: 'manual-srt', filename: 'captions.srt' },
      reviewStatus: 'needs-review',
      validationWarnings: expect.any(Array),
    }]);
    const [draft] = cuesToDrafts(segments);
    const edited = validateCueDrafts([{ ...draft, startText: '00:00:02,750' }], { durationMs: 8000 });
    const [applied] = toSubtitleSegments(edited.cues, { previous: segments });
    expect(applied).toMatchObject({
      id: draft.id,
      startMs: 2750,
      provider: segments[0].provider,
      reviewStatus: 'reviewed',
    });
    const roundTrip = new File([serializeSrt([applied])], 'edited.srt');
    const imported = await ManualSrtProvider.getSubtitles({ file: roundTrip, durationMs: 8000 });
    expect(imported.segments[0]).toMatchObject({ startMs: 2750, endMs: 3500, text: applied.text });
  });

  it('rejects invalid UTF-8, overlapping output, and a disabled provider', async () => {
    const malformed = new File([Uint8Array.of(0xc3, 0x28)], 'not-utf8.srt');
    await expect(ManualSrtProvider.getSubtitles({ file: malformed })).rejects.toThrow(/valid UTF-8/);
    const overlapping = new File([
      '1\n00:00:01,000 --> 00:00:03,000\nFirst\n\n2\n00:00:02,000 --> 00:00:04,000\nSecond\n',
    ], 'overlap.srt');
    const result = await ManualSrtProvider.getSubtitles({ file: overlapping });
    expect(result.segments).toEqual([]);
    expect(result.overlaps).toHaveLength(1);
    expect(LocalAiProvider.available).toBe(false);
    await expect(LocalAiProvider.getSubtitles({ file: fixture })).rejects.toThrow(/pending acceptance/);
  });

  it('rejects overlapping edits and allows adjacent millisecond cues', () => {
    const drafts = [
      { id: 'a', startText: '00:00:01,000', endText: '00:00:02,000', text: 'A' },
      { id: 'b', startText: '00:00:01,999', endText: '00:00:03,000', text: 'B' },
    ];
    expect(validateCueDrafts(drafts)).toMatchObject({
      isValid: false,
      errors: { b: { startText: expect.stringMatching(/overlaps/) } },
      cues: [],
    });
    drafts[1].startText = '00:00:02,000';
    expect(validateCueDrafts(drafts).isValid).toBe(true);
    drafts[1].text = 'B\n\nA';
    expect(validateCueDrafts(drafts).isValid).toBe(false);
  });
});
