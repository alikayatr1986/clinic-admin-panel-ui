import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatTime,
  isImageFile,
  isVideoFile,
  loadBrandAsset,
  loadMediaFiles,
  loadVideoElement,
  readableFileSize,
  revokeMediaItem,
} from './media-loader.utils';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('media-loader.utils', () => {
  it('detects supported image and video files by mime or extension', () => {
    expect(isImageFile(new File(['a'], 'photo.png', { type: 'image/png' }))).toBe(true);
    expect(isImageFile(new File(['a'], 'logo.svg', { type: '' }))).toBe(true);
    expect(isImageFile(new File(['a'], 'notes.txt', { type: 'text/plain' }))).toBe(false);

    expect(isVideoFile(new File(['a'], 'clip.mp4', { type: 'video/mp4' }))).toBe(true);
    expect(isVideoFile(new File(['a'], 'clip.mov', { type: '' }))).toBe(true);
    expect(isVideoFile(new File(['a'], 'photo.jpg', { type: 'image/jpeg' }))).toBe(false);
  });

  it('formats durations and file sizes', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(Number.NaN)).toBe('0:00');

    expect(readableFileSize(512)).toBe('1 KB');
    expect(readableFileSize(2048)).toBe('2 KB');
    expect(readableFileSize(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('loads valid media files while reporting unsupported ones without discarding valid items', async () => {
    let counter = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:item-${++counter}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const OriginalImage = globalThis.Image;
    class MockImage {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    try {
      const valid = new File(['img'], 'valid.png', { type: 'image/png' });
      const bad = new File(['txt'], 'bad.txt', { type: 'text/plain' });

      const result = await loadMediaFiles([valid, bad]);
      expect(result.added).toHaveLength(1);
      expect(result.added[0].file.name).toBe('valid.png');
      expect(result.added[0].width).toBe(800);
      expect(result.rejectedNames).toEqual(['bad.txt']);
    } finally {
      vi.stubGlobal('Image', OriginalImage);
    }
  });

  it('rejects non-image brand assets with an actionable message', async () => {
    const badFile = new File(['hello'], 'doc.pdf', { type: 'application/pdf' });
    await expect(loadBrandAsset(badFile)).rejects.toThrow(
      'Unsupported brand asset. Select a PNG, SVG, JPEG, or WebP image.',
    );
  });

  it('pauses video and revokes object URL on revokeMediaItem', () => {
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const video = document.createElement('video');
    const pauseSpy = vi.spyOn(video, 'pause').mockImplementation(() => {});
    const loadSpy = vi.spyOn(video, 'load').mockImplementation(() => {});

    revokeMediaItem({
      id: 'vid-1',
      file: new File(['v'], 'clip.mp4', { type: 'video/mp4' }),
      url: 'blob:vid-1',
      kind: 'video',
      element: video,
      width: 1920,
      height: 1080,
      duration: 12,
    });

    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith('blob:vid-1');
  });

  it('rejects and revokes object URL on loadVideoElement error, zero width, and zero duration', async () => {
    let counter = 0;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:bad-vid-${++counter}`);
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const OriginalCreateElement = document.createElement.bind(document);

    const mockVideoWith = (mode: 'error' | 'zero-width' | 'zero-duration') => {
      vi.spyOn(document, 'createElement').mockImplementationOnce(((tagName: string) => {
        const el = OriginalCreateElement(tagName);
        if (tagName === 'video') {
          Object.defineProperties(el, {
            videoWidth: { value: mode === 'zero-width' ? 0 : 1280, configurable: true },
            videoHeight: { value: 720, configurable: true },
            duration: { value: mode === 'zero-duration' ? 0 : 10, configurable: true },
            load: { value: vi.fn() },
          });
          Object.defineProperty(el, 'src', {
            set() {
              queueMicrotask(() => {
                if (mode === 'error') el.onerror?.(new Event('error'));
                else el.onloadeddata?.(new Event('loadeddata'));
              });
            },
            configurable: true,
          });
        }
        return el;
      }) as typeof document.createElement);
    };

    const file = new File(['v'], 'bad.mp4', { type: 'video/mp4' });

    mockVideoWith('error');
    await expect(loadVideoElement(file)).rejects.toThrow('This video file could not be decoded.');
    expect(revokeSpy).toHaveBeenCalledWith('blob:bad-vid-1');

    mockVideoWith('zero-width');
    await expect(loadVideoElement(file)).rejects.toThrow('This video file could not be decoded.');
    expect(revokeSpy).toHaveBeenCalledWith('blob:bad-vid-2');

    mockVideoWith('zero-duration');
    await expect(loadVideoElement(file)).rejects.toThrow('This video file could not be decoded.');
    expect(revokeSpy).toHaveBeenCalledWith('blob:bad-vid-3');
  });
});
