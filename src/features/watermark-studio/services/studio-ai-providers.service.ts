import { adminRequest } from '@/lib/api';
import type { StudioAIProvider } from '../types/watermark-studio.types';
import type { StudioTranscriptionProvider, StudioTranscriptionRequest, StudioTranslationRequest } from '../types/production-subtitles.types';
import { parseStudioTranscriptionCues, studioTranslationBatches, studioTranslationResults } from '../utils/production-subtitles.utils';

export function listProductionStudioAIProviders(signal: AbortSignal) {
  return adminRequest<{ data: StudioAIProvider[] }>('/admin/api/studio/production/ai-providers', { signal });
}

export function listProductionStudioTranscriptionProviders(signal: AbortSignal) {
  return adminRequest<{ data: StudioTranscriptionProvider[] }>('/admin/api/studio/production/transcription-providers', { signal });
}

export async function transcribeStudioVideo(input: StudioTranscriptionRequest) {
  const { provider, video, signal, confirmedAt } = input;
  const form = new FormData();
  form.set('accepted', 'true');
  form.set('consent_id', crypto.randomUUID());
  form.set('destination', provider.base_url);
  form.set('confirmed_at', confirmedAt);
  form.set('video', video.file, 'studio-upload.mp4');
  const response = await adminRequest<{ data: { cues: unknown; duration_ms: number } }>(
    `/admin/api/studio/production/transcription-providers/${encodeURIComponent(provider.id)}/transcribe`,
    {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'X-Expected-Revision': String(provider.revision) },
      body: form,
    },
  );
  signal.throwIfAborted();
  return { cues: parseStudioTranscriptionCues(response?.data?.cues, response?.data?.duration_ms), durationMs: response?.data?.duration_ms };
}

export async function translateStudioCues(input: StudioTranslationRequest) {
  const { provider, signal, clipDurationMs, confirmedAt } = input;
  const batches = studioTranslationBatches(input.source);
  const translations = new Map<string, string>();
  for (const cues of batches) {
    signal.throwIfAborted();
    const response = await adminRequest<{ data: unknown }>(
      `/admin/api/studio/production/ai-providers/${encodeURIComponent(provider.id)}/translate`,
      {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: { 'X-Expected-Revision': String(provider.revision) },
        body: JSON.stringify({
          clip_duration_ms: clipDurationMs,
          consent: {
            accepted: true,
            id: crypto.randomUUID(),
            destination: provider.base_url,
            confirmed_at: confirmedAt,
          },
          cues,
        }),
      },
    );
    signal.throwIfAborted();
    for (const { id, translation } of studioTranslationResults(response?.data, cues.map((cue) => cue.id))) {
      translations.set(id, translation);
    }
  }
  return translations;
}
