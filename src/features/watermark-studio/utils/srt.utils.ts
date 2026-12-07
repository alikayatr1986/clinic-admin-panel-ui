import type {
  CueDraft,
  CueDraftFieldErrors,
  SrtBlockError,
  SrtParseResult,
  SubtitleCue,
  SubtitleOverlapWarning,
  SubtitleWarning,
} from '../types/watermark-studio.types';

const SRT_TIMING_LINE_RE =
  /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})\s*-->\s*(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})(?:\s+.*)?$/;

const SRT_TIMESTAMP_RE = /^(\d{2,}):([0-5]\d):([0-5]\d),(\d{3})$/;

const CUE_NUMBER_RE = /^\d+$/;

function timestampGroupsToMs(
  hours: string,
  minutes: string,
  seconds: string,
  millis: string,
): number {
  return (
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1000 +
    Number(millis)
  );
}

export function formatSrtTimestamp(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
  const hours = Math.floor(safeMs / 3_600_000);
  const minutes = Math.floor((safeMs % 3_600_000) / 60_000);
  const seconds = Math.floor((safeMs % 60_000) / 1000);
  const millis = safeMs % 1000;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function generateCueId(index: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cue-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`;
}

export function validateCues(cues: SubtitleCue[]): SubtitleOverlapWarning[] {
  const warnings: SubtitleOverlapWarning[] = [];
  if (cues.length < 2) return warnings;

  const indexed = cues
    .map((cue, index) => ({ cue, cueNumber: index + 1 }))
    .sort((a, b) => a.cue.startMs - b.cue.startMs || a.cueNumber - b.cueNumber);

  let maxEndMs = indexed[0].cue.endMs;
  let maxEndCueNumber = indexed[0].cueNumber;

  for (let i = 1; i < indexed.length; i += 1) {
    const current = indexed[i].cue;
    const currentCueNumber = indexed[i].cueNumber;
    if (current.startMs < maxEndMs) {
      warnings.push({
        previousCueNumber: maxEndCueNumber,
        currentCueNumber,
        previousEndMs: maxEndMs,
        currentStartMs: current.startMs,
        message: `Cue ${currentCueNumber} (${formatSrtTimestamp(current.startMs)}) overlaps Cue ${maxEndCueNumber} (ends ${formatSrtTimestamp(maxEndMs)}).`,
      });
    }
    if (current.endMs > maxEndMs) {
      maxEndMs = current.endMs;
      maxEndCueNumber = currentCueNumber;
    }
  }

  return warnings;
}

export function parseSrt(
  raw: string,
  options?: { durationMs?: number },
): SrtParseResult {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (normalized.trim() === '') {
    return {
      cues: [],
      errors: [
        {
          blockNumber: 1,
          cueNumber: null,
          startLine: 1,
          reason: 'The SRT file is empty.',
        },
      ],
      warnings: [],
    };
  }

  const lines = normalized.split('\n');
  const blocks: Array<{ blockNumber: number; startLine: number; lines: string[] }> = [];

  let currentLines: string[] = [];
  let currentStartLine = 1;
  let blockNumber = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      if (currentLines.length > 0) {
        blockNumber += 1;
        blocks.push({
          blockNumber,
          startLine: currentStartLine,
          lines: currentLines,
        });
        currentLines = [];
      }
      continue;
    }

    if (currentLines.length === 0) {
      currentStartLine = i + 1;
    }
    currentLines.push(line);
  }

  if (currentLines.length > 0) {
    blockNumber += 1;
    blocks.push({
      blockNumber,
      startLine: currentStartLine,
      lines: currentLines,
    });
  }

  const durationMs =
    options?.durationMs !== undefined && options.durationMs > 0
      ? Math.round(options.durationMs)
      : undefined;

  const cues: SubtitleCue[] = [];
  const errors: SrtBlockError[] = [];

  for (const block of blocks) {
    const firstLineTrimmed = block.lines[0]?.trim() ?? '';
    const cueNumber = firstLineTrimmed || null;

    if (!CUE_NUMBER_RE.test(firstLineTrimmed) || Number(firstLineTrimmed) < 1) {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: 'Missing or invalid cue number.',
      });
      continue;
    }

    if (block.lines.length < 2) {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: 'Missing timing line and subtitle text.',
      });
      continue;
    }

    const timingLine = block.lines[1].trim();
    const match = SRT_TIMING_LINE_RE.exec(timingLine);
    if (!match) {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: 'Invalid timestamp format (expected HH:MM:SS,mmm --> HH:MM:SS,mmm).',
      });
      continue;
    }

    const startMs = timestampGroupsToMs(match[1], match[2], match[3], match[4]);
    const endMs = timestampGroupsToMs(match[5], match[6], match[7], match[8]);

    if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs) {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: 'End time must be after start time.',
      });
      continue;
    }

    if (durationMs !== undefined && endMs > durationMs) {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: `End time (${formatSrtTimestamp(endMs)}) exceeds video duration (${formatSrtTimestamp(durationMs)}).`,
      });
      continue;
    }

    const text = block.lines.slice(2).join('\n');
    if (text.trim() === '') {
      errors.push({
        blockNumber: block.blockNumber,
        cueNumber,
        startLine: block.startLine,
        reason: 'Cue text cannot be empty.',
      });
      continue;
    }

    cues.push({
      id: generateCueId(cues.length + 1),
      startMs,
      endMs,
      text,
    });
  }

  return {
    cues,
    errors,
    warnings: validateCues(cues),
  };
}

export function serializeSrt(cues: SubtitleCue[]): string {
  if (cues.length === 0) return '';

  return `${cues
    .map(
      (cue, index) =>
        `${index + 1}\n${formatSrtTimestamp(cue.startMs)} --> ${formatSrtTimestamp(cue.endMs)}\n${cue.text}`,
    )
    .join('\n\n')}\n`;
}

export function parseSrtTimestamp(value: string): number | null {
  const match = SRT_TIMESTAMP_RE.exec(value.trim());
  if (!match) return null;
  const ms = timestampGroupsToMs(match[1], match[2], match[3], match[4]);
  return Number.isSafeInteger(ms) ? ms : null;
}

export function cuesToDrafts(cues: SubtitleCue[]): CueDraft[] {
  return cues.map((cue) => ({
    id: cue.id,
    startText: formatSrtTimestamp(cue.startMs),
    endText: formatSrtTimestamp(cue.endMs),
    text: cue.text,
  }));
}

export function createNewCueDraft(
  existingDrafts: CueDraft[],
  durationMs?: number,
): CueDraft {
  const lastDraft = existingDrafts[existingDrafts.length - 1];
  const lastEndMs = lastDraft ? parseSrtTimestamp(lastDraft.endText) : null;
  const maxDurationMs =
    durationMs !== undefined && Number.isFinite(durationMs) && durationMs > 0
      ? Math.round(durationMs)
      : undefined;

  let startMs = lastEndMs !== null ? lastEndMs : 0;
  if (maxDurationMs !== undefined && startMs >= maxDurationMs) {
    startMs = Math.max(0, maxDurationMs - 1000);
  }
  let endMs = startMs + 2000;
  if (maxDurationMs !== undefined && endMs > maxDurationMs) {
    endMs = maxDurationMs;
  }
  if (endMs <= startMs) {
    endMs = startMs + 1000;
  }

  return {
    id: generateCueId(existingDrafts.length + 1),
    startText: formatSrtTimestamp(startMs),
    endText: formatSrtTimestamp(endMs),
    text: 'New subtitle',
  };
}

export function validateCueDrafts(
  drafts: CueDraft[],
  options?: { durationMs?: number },
): {
  isValid: boolean;
  errors: Record<string, CueDraftFieldErrors>;
  cues: SubtitleCue[];
} {
  const durationMs =
    options?.durationMs !== undefined &&
    Number.isFinite(options.durationMs) &&
    options.durationMs > 0
      ? Math.round(options.durationMs)
      : undefined;

  const errors: Record<string, CueDraftFieldErrors> = {};
  const cues: SubtitleCue[] = [];
  let isValid = true;

  for (const draft of drafts) {
    const fieldErrors: CueDraftFieldErrors = {};
    const startMs = parseSrtTimestamp(draft.startText);
    const endMs = parseSrtTimestamp(draft.endText);

    if (startMs === null) {
      fieldErrors.startText = 'Use HH:MM:SS,mmm format.';
    }
    if (endMs === null) {
      fieldErrors.endText = 'Use HH:MM:SS,mmm format.';
    }
    if (startMs !== null && endMs !== null) {
      if (endMs <= startMs) {
        fieldErrors.endText = 'End time must be after start time.';
      } else if (durationMs !== undefined && endMs > durationMs) {
        fieldErrors.endText = `End time exceeds video duration (${formatSrtTimestamp(durationMs)}).`;
      }
    }
    const text = draft.text.replace(/\r\n?/g, '\n').trim();
    if (text === '') {
      fieldErrors.text = 'Cue text cannot be empty.';
    } else if (text.split('\n').some((line) => !line.trim())) {
      fieldErrors.text = 'Remove blank lines inside the cue text.';
    }

    if (fieldErrors.startText || fieldErrors.endText || fieldErrors.text) {
      errors[draft.id] = fieldErrors;
      isValid = false;
    } else if (startMs !== null && endMs !== null) {
      cues.push({
        id: draft.id,
        startMs,
        endMs,
        text,
      });
    }
  }

  for (const overlap of validateCues(cues)) {
    const cue = cues[overlap.currentCueNumber - 1];
    errors[cue.id] = { startText: 'This cue overlaps another subtitle.' };
    isValid = false;
  }

  return {
    isValid,
    errors,
    cues: isValid ? cues : [],
  };
}

function splitTextAtMidpoint(text: string): [string, string] {
  const lines = text.split('\n');
  if (lines.length > 1) {
    const midLine = Math.ceil(lines.length / 2);
    const first = lines.slice(0, midLine).join('\n').trim();
    const second = lines.slice(midLine).join('\n').trim();
    return [first || text, second || first || text];
  }

  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const midWord = Math.ceil(words.length / 2);
    return [words.slice(0, midWord).join(' '), words.slice(midWord).join(' ')];
  }

  return [trimmed || 'Subtitle', trimmed || 'Subtitle'];
}

export function splitCueAtMidpoint(
  drafts: CueDraft[],
  cueId: string,
): { drafts: CueDraft[]; newCueId: string | null } {
  const index = drafts.findIndex((draft) => draft.id === cueId);
  if (index === -1) return { drafts, newCueId: null };

  const target = drafts[index];
  const startMs = parseSrtTimestamp(target.startText);
  const endMs = parseSrtTimestamp(target.endText);
  if (startMs === null || endMs === null || endMs - startMs < 2) {
    return { drafts, newCueId: null };
  }

  const midMs = Math.floor((startMs + endMs) / 2);
  if (midMs <= startMs || midMs >= endMs) {
    return { drafts, newCueId: null };
  }

  const [firstText, secondText] = splitTextAtMidpoint(target.text);
  const newCueId = generateCueId(drafts.length + 1);
  const firstDraft: CueDraft = {
    ...target,
    endText: formatSrtTimestamp(midMs),
    text: firstText,
  };
  const secondDraft: CueDraft = {
    id: newCueId,
    startText: formatSrtTimestamp(midMs),
    endText: target.endText,
    text: secondText,
  };

  return {
    drafts: [
      ...drafts.slice(0, index),
      firstDraft,
      secondDraft,
      ...drafts.slice(index + 1),
    ],
    newCueId,
  };
}

export function mergeAdjacentCues(
  drafts: CueDraft[],
  cueId: string,
): { drafts: CueDraft[]; mergedCueId: string | null } {
  const index = drafts.findIndex((draft) => draft.id === cueId);
  if (index === -1 || index >= drafts.length - 1) {
    return { drafts, mergedCueId: null };
  }

  const current = drafts[index];
  const next = drafts[index + 1];
  const currentStartMs = parseSrtTimestamp(current.startText);
  const nextEndMs = parseSrtTimestamp(next.endText);
  if (currentStartMs !== null && nextEndMs !== null && nextEndMs <= currentStartMs) {
    return { drafts, mergedCueId: null };
  }
  const mergedText = [current.text.trim(), next.text.trim()]
    .filter(Boolean)
    .join('\n');

  const mergedDraft: CueDraft = {
    id: current.id,
    startText: current.startText,
    endText: next.endText,
    text: mergedText || current.text || next.text,
  };

  return {
    drafts: [
      ...drafts.slice(0, index),
      mergedDraft,
      ...drafts.slice(index + 2),
    ],
    mergedCueId: current.id,
  };
}

export function selectActiveCues(
  cues: SubtitleCue[],
  timeMs: number,
): SubtitleCue[] {
  if (!Number.isFinite(timeMs) || cues.length === 0) return [];
  return cues
    .filter((cue) => cue.startMs <= timeMs && timeMs < cue.endMs)
    .sort((a, b) => a.startMs - b.startMs);
}

export function analyzeCueWarnings(cues: SubtitleCue[]): SubtitleWarning[] {
  const warnings: SubtitleWarning[] = [];

  for (const overlap of validateCues(cues)) {
    const cue = cues[overlap.currentCueNumber - 1];
    warnings.push({
      id: `overlap-${overlap.previousCueNumber}-${overlap.currentCueNumber}`,
      kind: 'overlap',
      cueNumber: overlap.currentCueNumber,
      cueId: cue?.id,
      message: overlap.message,
    });
  }

  cues.forEach((cue, index) => {
    const cueNumber = index + 1;
    const durationSec = (cue.endMs - cue.startMs) / 1000;
    const compactChars = cue.text.replace(/\s+/g, ' ').trim().length;
    if (durationSec > 0 && compactChars / durationSec > 20) {
      const cps = Math.round((compactChars / durationSec) * 10) / 10;
      warnings.push({
        id: `reading-speed-${cue.id}`,
        kind: 'reading-speed',
        cueNumber,
        cueId: cue.id,
        message: `Cue ${cueNumber} reading speed is ${cps} chars/s (recommended ≤ 20 chars/s).`,
      });
    }

    const lines = cue.text.split('\n');
    const maxLineLength = lines.reduce(
      (max, line) => Math.max(max, line.length),
      0,
    );
    if (maxLineLength > 42) {
      warnings.push({
        id: `long-line-${cue.id}`,
        kind: 'long-line',
        cueNumber,
        cueId: cue.id,
        message: `Cue ${cueNumber} has a line with ${maxLineLength} characters (recommended ≤ 42).`,
      });
    }

    if (lines.length > 2) {
      warnings.push({
        id: `line-count-${cue.id}`,
        kind: 'line-count',
        cueNumber,
        cueId: cue.id,
        message: `Cue ${cueNumber} has ${lines.length} lines (recommended ≤ 2 lines).`,
      });
    }
  });

  return warnings;
}
