import {
  LOCAL_RECOGNITION_MAX_BYTES,
  LOCAL_RECOGNITION_MAX_SECONDS,
  LOCAL_RECOGNITION_TIMEOUT_MS,
} from '../constants/local-recognition.constants';
import type { SubtitleCue } from '../types/watermark-studio.types';

export function localRecognitionEligibility(file: File, duration: number): string | null {
  if (!globalThis.isSecureContext || typeof Worker !== 'function' || typeof WebAssembly !== 'object') {
    return 'This browser cannot run local recognition.';
  }
  if (!Number.isFinite(duration) || duration <= 0 || duration > LOCAL_RECOGNITION_MAX_SECONDS ||
      file.size === 0 || file.size > LOCAL_RECOGNITION_MAX_BYTES) {
    return 'Choose a video up to 30 seconds and 64 MiB.';
  }
  return null;
}

export function parseLocalRecognitionCues(chunks: unknown, duration: number): SubtitleCue[] {
  if (!Array.isArray(chunks) || chunks.length > 100) throw new Error('Invalid Turkish cue output');
  let previousEnd = 0;
  return chunks.map((chunk, index) => {
    const timestamp = chunk?.timestamp;
    const text = typeof chunk?.text === 'string' ? chunk.text.trim() : '';
    if (!Array.isArray(timestamp) || timestamp.length !== 2 ||
        !timestamp.every(Number.isFinite) || !text || text.length > 1000) {
      throw new Error('Invalid Turkish cue output');
    }

    const [startMs, endMs] = timestamp.map((seconds) => Math.round(seconds * 1000));
    if (startMs < previousEnd || endMs <= startMs || endMs > Math.floor(duration * 1000)) {
      throw new Error('Invalid Turkish cue timing');
    }
    previousEnd = endMs;
    return { id: `source-${index + 1}`, startMs, endMs, text };
  });
}

export async function recognizeTurkishLocally(
  file: File,
  duration: number,
  signal: AbortSignal,
): Promise<SubtitleCue[]> {
  const ineligible = localRecognitionEligibility(file, duration);
  if (ineligible) throw new Error(ineligible);
  signal.throwIfAborted();

  const worker = new Worker(`${import.meta.env.BASE_URL}studio-asr/recognize.mjs`, { type: 'module' });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    return await new Promise<SubtitleCue[]>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      timeout = setTimeout(() => reject(new Error('Local recognition timed out.')), LOCAL_RECOGNITION_TIMEOUT_MS);
      worker.onerror = worker.onmessageerror = () => reject(new Error('The local recognition worker could not start.'));
      worker.onmessage = ({ data }) => {
        if (data?.failed) {
          reject(new Error('Local recognition failed. Check the local model files and video audio.'));
          return;
        }
        try {
          resolve(parseLocalRecognitionCues(data?.chunks, duration));
        } catch {
          reject(new Error('Recognition returned invalid cue timing or text.'));
        }
      };
      worker.postMessage({ file, duration });
    });
  } finally {
    worker.terminate();
    clearTimeout(timeout);
    if (abort) signal.removeEventListener('abort', abort);
  }
}
