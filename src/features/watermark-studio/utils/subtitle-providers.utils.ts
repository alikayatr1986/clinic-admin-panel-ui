import type {
  SubtitleCue,
  SubtitleProvider,
  SubtitleSegment,
} from '../types/watermark-studio.types';
import { analyzeCueWarnings, parseSrt } from './srt.utils';

function readBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    reader.readAsArrayBuffer(file);
  });
}

export function toSubtitleSegments(
  cues: SubtitleCue[],
  options: { filename?: string; previous?: SubtitleSegment[] } = {},
): SubtitleSegment[] {
  const priorById = new Map(options.previous?.map((segment) => [segment.id, segment]));
  const warningsById = new Map<string, SubtitleSegment['validationWarnings']>();
  const orderedCues = [...cues].sort((a, b) => a.startMs - b.startMs);
  for (const warning of analyzeCueWarnings(orderedCues)) {
    if (!warning.cueId) continue;
    const warnings = warningsById.get(warning.cueId) ?? [];
    warnings.push(warning);
    warningsById.set(warning.cueId, warnings);
  }

  return orderedCues.map((cue) => {
    const previous = priorById.get(cue.id);
    const changed = !previous || previous.startMs !== cue.startMs ||
      previous.endMs !== cue.endMs || previous.text !== cue.text;
    return {
      ...cue,
      sourceText: previous?.sourceText ?? null,
      sourceLanguage: previous?.sourceLanguage ?? null,
      targetLanguage: 'en',
      provider: previous?.provider ?? { id: 'manual-srt', filename: options.filename },
      validationWarnings: warningsById.get(cue.id) ?? [],
      reviewStatus: options.previous && changed ? 'reviewed' : previous?.reviewStatus ?? 'needs-review',
    };
  });
}

export const ManualSrtProvider: SubtitleProvider<'manual-srt'> = {
  id: 'manual-srt',
  available: true,
  async getSubtitles({ file, durationMs, signal }) {
    signal?.throwIfAborted();
    const bytes = await readBytes(file);
    signal?.throwIfAborted();
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(`"${file.name}" is not valid UTF-8 text. Save it as UTF-8 and try again.`);
    }

    const { cues, errors, warnings: overlaps } = parseSrt(text, { durationMs });
    return {
      segments: overlaps.length ? [] : toSubtitleSegments(cues, { filename: file.name }),
      errors,
      overlaps,
    };
  },
};

export const LocalAiProvider: SubtitleProvider<'local-ai'> = {
  id: 'local-ai',
  available: false,
  async getSubtitles() {
    throw new Error('Local AI subtitles are unavailable pending acceptance.');
  },
};
