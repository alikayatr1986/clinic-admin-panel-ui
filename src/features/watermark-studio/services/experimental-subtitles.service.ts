import { adminRequest, csrfToken } from '@/lib/api';
import type { ExperimentalSubtitleCue, StudioAIProvider, StudioTranslationConnection } from '../types/watermark-studio.types';

export function listStudioAIProviders(signal: AbortSignal) {
  return adminRequest<{ data: StudioAIProvider[] }>('/admin/api/studio/ai-providers', { signal });
}

export async function generateExperimentalSubtitles(
  file: File, token: string, asr: string, connection: StudioTranslationConnection,
  signal: AbortSignal, onStage: (stage: string) => void, translateOnly = false,
): Promise<ExperimentalSubtitleCue[]> {
  const query = new URLSearchParams({ asr, mode: translateOnly ? 'cue' : 'video' });
  if (connection.provider === 'saved') {
    query.set('connection_id', connection.id);
    query.set('revision', String(connection.revision));
  } else {
    query.set('provider', 'legacy');
    query.set('model', connection.model);
  }
  const csrf = csrfToken();
  if (!csrf) throw new Error('Sign in again before generating subtitles.');
  const response = await fetch(`/admin/__experimental-subtitles?${query}`, {
    method: 'POST',
    headers: { 'X-Studio-Token': token, 'X-Studio-Consent': '1', 'X-CSRF-Token': csrf },
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    body: file,
    signal,
  });
  if (response.status === 409 && connection.provider === 'saved') {
    throw new Error('The selected connection or local worker is unavailable. Refresh providers and review the destination before retrying.');
  }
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
