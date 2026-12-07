import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubRecordingAudioContext } from './video-export-test.utils';
import type { VideoExportSnapshot } from '../types/watermark-studio.types';
import {
  ExportCancelledError,
  buildExportVideoFilename,
  exportBrandedVideo,
  resolveVideoExportMime,
} from './video-export.utils';

function createSnapshot(
  overrides: Partial<VideoExportSnapshot> = {},
): VideoExportSnapshot {
  return {
    mediaId: 'vid-1',
    sourceUrl: 'blob:video-1',
    sourceName: 'clinic-clip.mp4',
    width: 1280,
    height: 720,
    durationSec: 2,
    icon: null,
    iconSettings: {
      enabled: false,
      size: 16,
      opacity: 20,
      position: 'center',
      mode: 'single',
    },
    logo: null,
    logoSettings: {
      enabled: false,
      size: 20,
      opacity: 85,
      position: 'bottom-right',
    },
    cues: [
      {
        id: 'c1',
        startMs: 500,
        endMs: 1500,
        text: 'Exported caption',
      },
    ],
    subtitleStyle: {
      fontFamily: 'sans',
      fontSizePercent: 4,
      color: '#ffffff',
      bold: true,
      backgroundOpacity: 65,
      outline: true,
      position: 'bottom',
      marginPercent: 5,
    },
    subtitleEnabled: true,
    format: 'webm',
    bitrateMbps: 8,
    ...overrides,
  };
}

describe('video-export.utils', () => {
  const OriginalMediaRecorder = globalThis.MediaRecorder;
  const originalCaptureStream = HTMLCanvasElement.prototype.captureStream;
  const originalCreateElement = document.createElement.bind(document);

  beforeEach(() => stubRecordingAudioContext());

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal('MediaRecorder', OriginalMediaRecorder);
    HTMLCanvasElement.prototype.captureStream = originalCaptureStream;
    vi.restoreAllMocks();
  });

  it('throws when MediaRecorder or captureStream is unavailable', () => {
    vi.stubGlobal('MediaRecorder', undefined);
    expect(() => resolveVideoExportMime('auto')).toThrow(
      /not supported in this browser/i,
    );
  });

  it('rejects unsupported explicit MP4 format without silent fallback to WebM', () => {
    HTMLCanvasElement.prototype.captureStream = vi.fn();
    vi.stubGlobal('MediaRecorder', {
      isTypeSupported: (mime: string) => mime.startsWith('video/webm'),
    });

    expect(() => resolveVideoExportMime('mp4')).toThrow(
      /MP4 export is not supported.*Choose WebM or Automatic/i,
    );
    expect(resolveVideoExportMime('auto')).toBe('video/webm;codecs=vp9,opus');

    vi.stubGlobal('MediaRecorder', {
      isTypeSupported: (mime: string) => mime.startsWith('video/mp4'),
    });
    expect(() => resolveVideoExportMime('webm')).toThrow(
      /WebM export is not supported.*Choose MP4 or Automatic/i,
    );
  });

  it('builds sanitized exported video filenames', () => {
    expect(buildExportVideoFilename('patient-visit.mov', 'webm')).toBe(
      'patient-visit-watermarked.webm',
    );
  });

  it('records using a detached video clock, preserves bitrate, and cleans up resources', async () => {
    const trackStop = vi.fn();
    const mockStream = {
      getTracks: () => [{ stop: trackStop }],
      addTrack: vi.fn(),
    } as unknown as MediaStream;
    HTMLCanvasElement.prototype.captureStream = vi.fn(() => mockStream);

    const recorderInstances: Array<{
      mimeType: string;
      options: MediaRecorderOptions;
      state: string;
    }> = [];

    class MockMediaRecorder {
      static isTypeSupported = (mime: string) => mime.startsWith('video/webm');
      mimeType: string;
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;

      constructor(_stream: MediaStream, options: MediaRecorderOptions) {
        this.mimeType = options.mimeType ?? 'video/webm';
        recorderInstances.push({
          mimeType: this.mimeType,
          options,
          state: this.state,
        });
      }

      start() {
        this.state = 'recording';
      }

      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({
          data: new Blob(['webm-bytes'], { type: this.mimeType }),
        });
        this.onstop?.();
      }
    }
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);

    const mockCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn((t: string) => ({ width: t.length * 10 })),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    const pauseSpy = vi.fn();
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 2, configurable: true },
          currentTime: { value: 1, writable: true, configurable: true },
          play: {
            value: vi.fn(async () => {
              setTimeout(() => {
                (el as HTMLVideoElement).onended?.(new Event('ended'));
              }, 25);
            }),
          },
          pause: { value: pauseSpy },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'src', {
          set(val: string) {
            if (val) {
              queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
            }
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    const stages: string[] = [];
    const result = await exportBrandedVideo(createSnapshot({ bitrateMbps: 16 }), {
      onStageChange: (s) => stages.push(s),
    });

    expect(result.ext).toBe('webm');
    expect(result.actualMime).toBe('video/webm;codecs=vp9,opus');
    expect(result.filename).toBe('clinic-clip-watermarked.webm');
    expect(recorderInstances[0].options.videoBitsPerSecond).toBe(16_000_000);
    expect(mockCtx.fillText).toHaveBeenCalledWith(
      'Exported caption',
      expect.any(Number),
      expect.any(Number),
    );
    expect(stages).toEqual(['preparing', 'recording', 'finalizing']);
    expect(trackStop).toHaveBeenCalled();
    expect(pauseSpy).toHaveBeenCalled();

    vi.stubGlobal('AudioContext', undefined);
    await expect(exportBrandedVideo(createSnapshot())).rejects.toThrow(/preserve the source audio/);
    expect(recorderInstances).toHaveLength(1);
  });

  it('rejects and cleans up resources on video load error, zero dimensions, and recorder error', async () => {
    const trackStop = vi.fn();
    const mockStream = {
      getTracks: () => [{ stop: trackStop }],
      addTrack: vi.fn(),
    } as unknown as MediaStream;
    HTMLCanvasElement.prototype.captureStream = vi.fn(() => mockStream);

    class ErrorMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = 'video/webm';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
        setTimeout(() => this.onerror?.(), 10);
      }
      stop() {
        this.state = 'inactive';
      }
    }
    vi.stubGlobal('MediaRecorder', ErrorMediaRecorder);

    const mockCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 50 })),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    let videoMode: 'load-error' | 'zero-dim' | 'recorder-error' = 'load-error';
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { get: () => (videoMode === 'zero-dim' ? 0 : 640), configurable: true },
          videoHeight: { get: () => (videoMode === 'zero-dim' ? 0 : 360), configurable: true },
          duration: { value: 2, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'src', {
          set(val: string) {
            if (!val) return;
            queueMicrotask(() => {
              if (videoMode === 'load-error') el.onerror?.(new Event('error'));
              else el.onloadeddata?.(new Event('loadeddata'));
            });
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    await expect(exportBrandedVideo(createSnapshot())).rejects.toThrow(
      /Could not open this video for export/i,
    );

    videoMode = 'zero-dim';
    await expect(exportBrandedVideo(createSnapshot())).rejects.toThrow(
      /Video dimensions could not be read/i,
    );

    videoMode = 'recorder-error';
    await expect(exportBrandedVideo(createSnapshot())).rejects.toThrow(
      /Video recording failed during export/i,
    );
    expect(trackStop).toHaveBeenCalled();
  });

  it('rejects with ExportCancelledError and releases resources when AbortSignal aborts mid-recording', async () => {
    const trackStop = vi.fn();
    const mockStream = {
      getTracks: () => [{ stop: trackStop }],
      addTrack: vi.fn(),
    } as unknown as MediaStream;
    HTMLCanvasElement.prototype.captureStream = vi.fn(() => mockStream);

    let fireDelayedOnStop!: () => void;
    class CancelMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = 'video/webm';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        fireDelayedOnStop = () => {
          this.ondataavailable?.({ data: new Blob(['late'], { type: 'video/webm' }) });
          this.onstop?.();
        };
      }
    }
    vi.stubGlobal('MediaRecorder', CancelMediaRecorder);

    const mockCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 50 })),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 640, configurable: true },
          videoHeight: { value: 360, configurable: true },
          duration: { value: 4, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'src', {
          set(val: string) {
            if (val) queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    const controller = new AbortController();
    const promise = exportBrandedVideo(createSnapshot(), { signal: controller.signal });
    await new Promise((r) => setTimeout(r, 10));
    controller.abort();
    fireDelayedOnStop?.();

    await expect(promise).rejects.toBeInstanceOf(ExportCancelledError);
    expect(trackStop).toHaveBeenCalled();
  });
});
