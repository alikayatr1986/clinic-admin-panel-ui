import type { ExperimentalSubtitleCue } from '../types/watermark-studio.types';

export async function generateExperimentalSubtitles(
  file: File, token: string, asr: string, model: string,
  signal: AbortSignal, onStage: (stage: string) => void, translateOnly = false,
): Promise<ExperimentalSubtitleCue[]> {
  const query = new URLSearchParams({ asr, model, mode: translateOnly ? 'cue' : 'video' });
  const response = await fetch(`/admin/__experimental-subtitles?${query}`, {
    method: 'POST', headers: { 'X-Studio-Token': token }, body: file, signal,
  });
  if (!response.ok || !response.body) {
    throw new Error('Local worker unavailable. Check the development launch settings and session token.');
  }
  let pending = '';
  let cues: ExperimentalSubtitleCue[] | undefined;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        const event = JSON.parse(line);
        if (event.error) throw new Error(event.error);
        if (event.stage) onStage(event.stage);
        if (Array.isArray(event.cues)) cues = event.cues;
      }
    }
  } finally {
    await reader.cancel();
  }
  if (!cues?.length) throw new Error('The local worker did not return any cues.');
  return cues;
}
