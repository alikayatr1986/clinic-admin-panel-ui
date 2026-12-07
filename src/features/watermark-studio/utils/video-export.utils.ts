import type {
  MediaItem,
  VideoExportCapabilities,
  VideoExportFormat,
  VideoExportResult,
  VideoExportSnapshot,
  VideoExportStage,
} from '../types/watermark-studio.types';
import { drawComposite, sanitizeBaseFilename } from './compositor.utils';

const MP4_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.420034,mp4a.40.2',
  'video/mp4',
] as const;

const WEBM_MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
] as const;

const VIDEO_LOAD_TIMEOUT_MS = 20_000;

export class ExportCancelledError extends Error {
  constructor(message = 'Video export was cancelled.') {
    super(message);
    this.name = 'ExportCancelledError';
  }
}

async function waitForExportStep(pending: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return pending;

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new ExportCancelledError());
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    await Promise.race([pending, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function supportsRecordingApis(): {
  hasMediaRecorder: boolean;
  hasCaptureStream: boolean;
} {
  const hasMediaRecorder =
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function';
  const hasCaptureStream =
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';
  return { hasMediaRecorder, hasCaptureStream };
}

export function detectSupportedVideoFormats(): VideoExportCapabilities {
  const { hasMediaRecorder, hasCaptureStream } = supportsRecordingApis();
  if (!hasMediaRecorder || !hasCaptureStream) {
    return {
      hasMediaRecorder,
      hasCaptureStream,
      mp4Supported: false,
      webmSupported: false,
    };
  }

  return {
    hasMediaRecorder,
    hasCaptureStream,
    mp4Supported: MP4_MIME_CANDIDATES.some((mime) =>
      MediaRecorder.isTypeSupported(mime),
    ),
    webmSupported: WEBM_MIME_CANDIDATES.some((mime) =>
      MediaRecorder.isTypeSupported(mime),
    ),
  };
}

export function resolveVideoExportMime(format: VideoExportFormat): string {
  const capabilities = detectSupportedVideoFormats();
  if (!capabilities.hasMediaRecorder || !capabilities.hasCaptureStream) {
    throw new Error(
      'Video export is not supported in this browser. Try desktop Chrome or Edge.',
    );
  }

  const candidates =
    format === 'mp4'
      ? MP4_MIME_CANDIDATES
      : format === 'webm'
      ? WEBM_MIME_CANDIDATES
      : [...MP4_MIME_CANDIDATES, ...WEBM_MIME_CANDIDATES];

  const match = candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
  if (match) return match;

  if (format === 'mp4' && capabilities.webmSupported) {
    throw new Error(
      'MP4 export is not supported in this browser. Choose WebM or Automatic.',
    );
  }
  if (format === 'webm' && capabilities.mp4Supported) {
    throw new Error(
      'WebM export is not supported in this browser. Choose MP4 or Automatic.',
    );
  }
  throw new Error(
    'Selected video format is not supported in this browser. Try Automatic.',
  );
}

export function buildExportVideoFilename(
  originalName: string,
  ext: 'mp4' | 'webm',
): string {
  return `${sanitizeBaseFilename(originalName)}-watermarked.${ext}`;
}

function createRecordingVideo(
  sourceUrl: string,
  signal?: AbortSignal,
): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ExportCancelledError());
      return;
    }

    const video = document.createElement('video');
    video.preload = 'auto';
    video.playsInline = true;
    video.muted = false;

    let timer: ReturnType<typeof setTimeout> | null = null;

    const cleanupListeners = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      video.onloadeddata = null;
      video.onerror = null;
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      cleanupListeners();
      video.src = '';
      video.load();
      reject(new ExportCancelledError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    timer = setTimeout(() => {
      cleanupListeners();
      video.src = '';
      video.load();
      reject(new Error('Timed out loading video for export.'));
    }, VIDEO_LOAD_TIMEOUT_MS);

    video.onloadeddata = () => {
      cleanupListeners();
      if (video.videoWidth <= 0 || video.videoHeight <= 0) {
        video.src = '';
        video.load();
        reject(new Error('Video dimensions could not be read for export.'));
        return;
      }
      resolve(video);
    };

    video.onerror = () => {
      cleanupListeners();
      video.src = '';
      video.load();
      reject(new Error('Could not open this video for export.'));
    };

    video.src = sourceUrl;
  });
}

export async function exportBrandedVideo(
  snapshot: VideoExportSnapshot,
  callbacks?: {
    signal?: AbortSignal;
    onStageChange?: (stage: VideoExportStage) => void;
    onProgress?: (ratio: number) => void;
  },
): Promise<VideoExportResult> {
  const signal = callbacks?.signal;
  if (signal?.aborted) {
    throw new ExportCancelledError();
  }

  // Validate browser capability and explicit format BEFORE creating recording elements.
  const selectedMime = resolveVideoExportMime(snapshot.format);
  callbacks?.onStageChange?.('preparing');
  callbacks?.onProgress?.(0);

  const video = await createRecordingVideo(snapshot.sourceUrl, signal);
  if (signal?.aborted) {
    video.src = '';
    video.load();
    throw new ExportCancelledError();
  }
  const canvas = document.createElement('canvas');
  canvas.width = snapshot.width > 0 ? snapshot.width : video.videoWidth;
  canvas.height = snapshot.height > 0 ? snapshot.height : video.videoHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    video.src = '';
    video.load();
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('Could not initialize video export canvas.');
  }

  const recordingItem: MediaItem = {
    id: snapshot.mediaId,
    file: new File([], snapshot.sourceName),
    url: snapshot.sourceUrl,
    kind: 'video',
    element: video,
    width: canvas.width,
    height: canvas.height,
    duration:
      Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : snapshot.durationSec,
  };

  const drawAtVideoTime = (timeMs: number) => {
    drawComposite(ctx, {
      item: recordingItem,
      width: canvas.width,
      height: canvas.height,
      icon: snapshot.icon,
      iconSettings: snapshot.iconSettings,
      logo: snapshot.logo,
      logoSettings: snapshot.logoSettings,
      subtitles: {
        cues: snapshot.cues,
        style: snapshot.subtitleStyle,
        enabled: snapshot.subtitleEnabled,
        timeMs,
      },
    });
  };

  let stream: MediaStream | null = null;

  let audioCtx: AudioContext | null = null;
  let audioSource: MediaElementAudioSourceNode | null = null;
  let rafId: number | null = null;
  let recorder: MediaRecorder | null = null;
  let abortHandler: (() => void) | null = null;

  try {
    drawAtVideoTime(0);
    stream = canvas.captureStream(30);
    const AudioCtor = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    try {
      if (!AudioCtor) throw new Error('AudioContext is unavailable.');
      audioCtx = new AudioCtor();
      audioSource = audioCtx.createMediaElementSource(video);
      const destination = audioCtx.createMediaStreamDestination();
      audioSource.connect(destination);
      const tracks = destination.stream.getAudioTracks();
      if (tracks.length === 0) throw new Error('Audio capture returned no tracks.');
      for (const track of tracks) stream.addTrack(track);
      if (audioCtx.state === 'suspended') {
        await waitForExportStep(audioCtx.resume(), signal);
      }
    } catch (error) {
      if (error instanceof ExportCancelledError) throw error;
      throw new Error('Could not preserve the source audio. Try video export in desktop Chrome or Edge.');
    }

    const chunks: BlobPart[] = [];
    let recordingError: Error | null = null;
    let cancelled = Boolean(signal?.aborted);
    recorder = new MediaRecorder(stream, {
      mimeType: selectedMime,
      videoBitsPerSecond: snapshot.bitrateMbps * 1_000_000,
      audioBitsPerSecond: 192_000,
    });

    const recordedBlobPromise = new Promise<Blob>((resolve, reject) => {
      if (!recorder) {
        reject(new Error('Video recorder could not be initialized.'));
        return;
      }
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0 && !cancelled) {
          chunks.push(event.data);
        }
      };
      recorder.onerror = () => {
        if (cancelled || signal?.aborted) {
          reject(new ExportCancelledError());
          return;
        }
        reject(new Error('Video recording failed during export.'));
      };
      recorder.onstop = () => {
        if (cancelled || signal?.aborted) {
          reject(new ExportCancelledError());
          return;
        }
        if (recordingError) {
          reject(recordingError);
          return;
        }
        const actualMime = recorder?.mimeType || selectedMime;
        const blob = new Blob(chunks, { type: actualMime });
        if (blob.size === 0) {
          reject(new Error('Recorded video is empty.'));
          return;
        }
        resolve(blob);
      };
    });
    // Prevent unhandled rejection if video.play() throws before recordedBlobPromise is awaited.
    recordedBlobPromise.catch(() => {});

    const stopRecording = (finalizing = true) => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      video.pause();
      if (recorder && recorder.state !== 'inactive') {
        if (finalizing) {
          callbacks?.onStageChange?.('finalizing');
        }
        recorder.stop();
      }
    };

    abortHandler = () => {
      cancelled = true;
      stopRecording(false);
    };
    if (signal) {
      if (signal.aborted) {
        abortHandler();
        throw new ExportCancelledError();
      }
      signal.addEventListener('abort', abortHandler, { once: true });
    }

    video.onended = () => {
      const endMs = Math.round(
        (Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : video.currentTime) * 1000,
      );
      drawAtVideoTime(endMs);
      callbacks?.onProgress?.(1);
      stopRecording();
    };

    video.onerror = () => {
      recordingError = new Error('Video playback failed during export.');
      stopRecording();
    };

    const renderLoop = () => {
      if (!recorder || recorder.state === 'inactive' || cancelled) return;
      const safeCurrent = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const timeMs = Math.max(0, Math.round(safeCurrent * 1000));
      drawAtVideoTime(timeMs);
      const total = recordingItem.duration;
      if (Number.isFinite(total) && total > 0) {
        callbacks?.onProgress?.(Math.max(0, Math.min(0.99, safeCurrent / total)));
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    callbacks?.onStageChange?.('recording');
    recorder.start(1000);
    await waitForExportStep(video.play(), signal);
    renderLoop();

    const blob = await recordedBlobPromise;
    const actualMime = recorder.mimeType || selectedMime;
    const ext: 'mp4' | 'webm' = actualMime.toLowerCase().includes('mp4')
      ? 'mp4'
      : 'webm';

    return {
      blob,
      filename: buildExportVideoFilename(snapshot.sourceName, ext),
      actualMime,
      ext,
      requestedFormat: snapshot.format,
    };
  } finally {
    if (signal && abortHandler) {
      signal.removeEventListener('abort', abortHandler);
    }
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    video.onended = null;
    video.onerror = null;
    video.pause();
    video.src = '';
    video.load();
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore stop errors during cleanup.
      }
    }
    for (const track of stream?.getTracks() ?? []) {
      track.stop();
    }
    audioSource?.disconnect();
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    canvas.width = 0;
    canvas.height = 0;
  }
}
