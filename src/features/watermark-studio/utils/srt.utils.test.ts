import { describe, expect, it } from 'vitest';
import {
  analyzeCueWarnings,
  formatSrtTimestamp,
  mergeAdjacentCues,
  parseSrt,
  parseSrtTimestamp,
  selectActiveCues,
  serializeSrt,
  splitCueAtMidpoint,
  validateCueDrafts,
  validateCues,
} from './srt.utils';

describe('srt.utils', () => {
  it('formats milliseconds as HH:MM:SS,mmm and guards non-finite values', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(1234)).toBe('00:00:01,234');
    expect(formatSrtTimestamp(3_661_005)).toBe('01:01:01,005');
    expect(formatSrtTimestamp(-50)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(Number.NaN)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(Number.POSITIVE_INFINITY)).toBe('00:00:00,000');
  });

  it('parses and round-trips UTF-8 BOM, CRLF, multiline Unicode, markup text, and missing final newline', () => {
    const raw =
      '\uFEFF10\r\n00:00:01,050 --> 00:00:03,500\r\nسلام دنیا\r\n<b>Clinic</b> line 2\r\n\r\n25\r\n00:00:04,000 --> 00:00:06,250\r\n<script>alert(1)</script>';

    const result = parseSrt(raw);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.cues).toHaveLength(2);
    expect(result.cues[0]).toMatchObject({
      startMs: 1050,
      endMs: 3500,
      text: 'سلام دنیا\n<b>Clinic</b> line 2',
    });
    expect(result.cues[1]).toMatchObject({
      startMs: 4000,
      endMs: 6250,
      text: '<script>alert(1)</script>',
    });

    expect(serializeSrt(result.cues)).toBe(
      '1\n00:00:01,050 --> 00:00:03,500\nسلام دنیا\n<b>Clinic</b> line 2\n\n2\n00:00:04,000 --> 00:00:06,250\n<script>alert(1)</script>\n',
    );
  });

  it('reports malformed blocks by block number, cue number, and start line', () => {
    const raw = [
      '1',
      '00:00:01.000 --> 00:00:02,000',
      'Dot separator',
      '',
      '2',
      '00:00:05,000 --> 00:00:05,000',
      'Equal start and end',
      '',
      '3',
      '00:00:06,000 --> 00:00:08,000',
      '',
      '4',
      '00:00:09,000 --> 00:00:12,000',
      'Exceeds 10s video duration',
      '',
      '5',
      '00:00:07,000 --> 00:00:09,500',
      'Valid cue within duration',
    ].join('\n');

    const result = parseSrt(raw, { durationMs: 10_000 });
    expect(result.cues).toHaveLength(1);
    expect(result.cues[0].text).toBe('Valid cue within duration');
    expect(result.errors).toEqual([
      {
        blockNumber: 1,
        cueNumber: '1',
        startLine: 1,
        reason: 'Invalid timestamp format (expected HH:MM:SS,mmm --> HH:MM:SS,mmm).',
      },
      {
        blockNumber: 2,
        cueNumber: '2',
        startLine: 5,
        reason: 'End time must be after start time.',
      },
      {
        blockNumber: 3,
        cueNumber: '3',
        startLine: 9,
        reason: 'Cue text cannot be empty.',
      },
      {
        blockNumber: 4,
        cueNumber: '4',
        startLine: 12,
        reason: 'End time (00:00:12,000) exceeds video duration (00:00:10,000).',
      },
    ]);
  });

  it('flags overlapping cues without rewriting or reordering them', () => {
    const raw = [
      '1',
      '00:00:01,000 --> 00:00:04,000',
      'First cue',
      '',
      '2',
      '00:00:03,200 --> 00:00:06,000',
      'Overlapping cue',
    ].join('\n');

    const result = parseSrt(raw);
    expect(result.errors).toEqual([]);
    expect(result.cues).toHaveLength(2);
    expect(result.cues[0].endMs).toBe(4000);
    expect(result.cues[1].startMs).toBe(3200);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({
      previousCueNumber: 1,
      currentCueNumber: 2,
      previousEndMs: 4000,
      currentStartMs: 3200,
    });
    expect(validateCues(result.cues)).toHaveLength(1);
  });

  it('rejects empty SRT files with an error', () => {
    const result = parseSrt('\uFEFF   \r\n  ');
    expect(result.cues).toEqual([]);
    expect(result.errors).toEqual([
      {
        blockNumber: 1,
        cueNumber: null,
        startLine: 1,
        reason: 'The SRT file is empty.',
      },
    ]);
  });

  it('reports single-line blocks and zero or non-numeric cue numbers', () => {
    const raw = [
      '1',
      '',
      '0',
      '00:00:01,000 --> 00:00:02,000',
      'Zero cue number',
      '',
      'abc',
      '00:00:03,000 --> 00:00:04,000',
      'Non-numeric cue number',
    ].join('\n');

    const result = parseSrt(raw);
    expect(result.cues).toEqual([]);
    expect(result.errors).toEqual([
      {
        blockNumber: 1,
        cueNumber: '1',
        startLine: 1,
        reason: 'Missing timing line and subtitle text.',
      },
      {
        blockNumber: 2,
        cueNumber: '0',
        startLine: 3,
        reason: 'Missing or invalid cue number.',
      },
      {
        blockNumber: 3,
        cueNumber: 'abc',
        startLine: 7,
        reason: 'Missing or invalid cue number.',
      },
    ]);
  });

  it('flags non-adjacent overlaps against the running max end time', () => {
    const raw = [
      '1',
      '00:00:00,000 --> 00:00:10,000',
      'Long first cue',
      '',
      '2',
      '00:00:02,000 --> 00:00:04,000',
      'Nested second cue',
      '',
      '3',
      '00:00:05,000 --> 00:00:06,000',
      'Also overlaps cue 1 even though after cue 2',
    ].join('\n');

    const result = parseSrt(raw);
    expect(result.errors).toEqual([]);
    expect(result.cues).toHaveLength(3);
    expect(result.warnings).toHaveLength(2);
    expect(result.warnings[0]).toMatchObject({
      previousCueNumber: 1,
      currentCueNumber: 2,
      previousEndMs: 10_000,
      currentStartMs: 2_000,
    });
    expect(result.warnings[1]).toMatchObject({
      previousCueNumber: 1,
      currentCueNumber: 3,
      previousEndMs: 10_000,
      currentStartMs: 5_000,
    });
  });

  it('parses timestamps and validates cue drafts immediately', () => {
    expect(parseSrtTimestamp('00:01:02,345')).toBe(62_345);
    expect(parseSrtTimestamp('00:01:60,000')).toBeNull();
    expect(parseSrtTimestamp('invalid')).toBeNull();

    const invalid = validateCueDrafts(
      [
        {
          id: 'd1',
          startText: 'bad',
          endText: '00:00:02,000',
          text: '',
        },
        {
          id: 'd2',
          startText: '00:00:05,000',
          endText: '00:00:05,000',
          text: 'Equal bounds',
        },
        {
          id: 'd3',
          startText: '00:00:06,000',
          endText: '00:00:12,000',
          text: 'Past duration',
        },
      ],
      { durationMs: 10_000 },
    );
    expect(invalid.isValid).toBe(false);
    expect(invalid.cues).toEqual([]);
    expect(invalid.errors.d1).toEqual({
      startText: 'Use HH:MM:SS,mmm format.',
      text: 'Cue text cannot be empty.',
    });
    expect(invalid.errors.d2?.endText).toBe('End time must be after start time.');
    expect(invalid.errors.d3?.endText).toContain('exceeds video duration');

    const valid = validateCueDrafts(
      [
        {
          id: 'd1',
          startText: '00:00:01,000',
          endText: '00:00:03,000',
          text: 'Valid cue',
        },
      ],
      { durationMs: 10_000 },
    );
    expect(valid.isValid).toBe(true);
    expect(valid.errors).toEqual({});
    expect(valid.cues).toEqual([
      { id: 'd1', startMs: 1000, endMs: 3000, text: 'Valid cue' },
    ]);
  });

  it('splits a cue at midpoint and merges adjacent cues without mutating invalid cues', () => {
    const drafts = [
      {
        id: 'c1',
        startText: '00:00:00,000',
        endText: '00:00:04,000',
        text: 'Hello clinic patients',
      },
      {
        id: 'c2',
        startText: '00:00:05,000',
        endText: '00:00:08,000',
        text: 'Welcome back',
      },
    ];

    const split = splitCueAtMidpoint(drafts, 'c1');
    expect(split.newCueId).not.toBeNull();
    expect(split.drafts).toHaveLength(3);
    expect(split.drafts[0]).toMatchObject({
      id: 'c1',
      startText: '00:00:00,000',
      endText: '00:00:02,000',
      text: 'Hello clinic',
    });
    expect(split.drafts[1]).toMatchObject({
      id: split.newCueId,
      startText: '00:00:02,000',
      endText: '00:00:04,000',
      text: 'patients',
    });

    const merged = mergeAdjacentCues(split.drafts, 'c1');
    expect(merged.mergedCueId).toBe('c1');
    expect(merged.drafts).toHaveLength(2);
    expect(merged.drafts[0]).toMatchObject({
      id: 'c1',
      startText: '00:00:00,000',
      endText: '00:00:04,000',
      text: 'Hello clinic\npatients',
    });
  });

  it('selects active cues on [startMs, endMs) in stable start-time order', () => {
    const cues = [
      { id: 'late', startMs: 2000, endMs: 5000, text: 'Second' },
      { id: 'early', startMs: 1000, endMs: 4000, text: 'First' },
    ];

    expect(selectActiveCues(cues, 999)).toEqual([]);
    expect(selectActiveCues(cues, 1000).map((c) => c.id)).toEqual(['early']);
    expect(selectActiveCues(cues, 2500).map((c) => c.id)).toEqual(['early', 'late']);
    expect(selectActiveCues(cues, 4000).map((c) => c.id)).toEqual(['late']);
    expect(selectActiveCues(cues, 5000)).toEqual([]);
  });

  it('analyzes overlap, reading speed, long lines, and line count without mutating text', () => {
    const longLine = 'A'.repeat(45);
    const cues = [
      {
        id: 'c1',
        startMs: 0,
        endMs: 1000,
        text: `${longLine}\nLine 2\nLine 3`,
      },
      {
        id: 'c2',
        startMs: 500,
        endMs: 2500,
        text: 'Overlapping cue',
      },
    ];

    const warnings = analyzeCueWarnings(cues);
    const kinds = warnings.map((w) => w.kind);
    expect(kinds).toContain('overlap');
    expect(kinds).toContain('reading-speed');
    expect(kinds).toContain('long-line');
    expect(kinds).toContain('line-count');
    expect(cues[0].text).toBe(`${longLine}\nLine 2\nLine 3`);
  });
});
