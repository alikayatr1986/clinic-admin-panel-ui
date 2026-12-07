import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubRecordingAudioContext } from '../utils/video-export-test.utils';
import { WatermarkStudioPage } from './WatermarkStudioPage';

function createMockCanvasContext() {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setTransform: vi.fn(),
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
}

describe('WatermarkStudioPage', () => {
  let blobCounter = 0;
  let mockCtx: CanvasRenderingContext2D;
  let OriginalImage: typeof Image;
  let OriginalCreateElement: typeof document.createElement;

  beforeEach(() => {
    stubRecordingAudioContext();
    blobCounter = 0;
    mockCtx = createMockCanvasContext();
    OriginalImage = globalThis.Image;
    OriginalCreateElement = document.createElement.bind(document);

    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-${++blobCounter}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(mockCtx);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, mime) => {
      callback(new Blob(['img-bytes'], { type: mime ?? 'image/png' }));
    });

    class MockImage {
      naturalWidth = 1000;
      naturalHeight = 800;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.stubGlobal('Image', OriginalImage);
    vi.restoreAllMocks();
  });

  it('renders empty state, offline-tab guidance, and disabled export button', () => {
    render(<WatermarkStudioPage />);

    expect(
      screen.getByText(/Keep this signed-in tab open for offline SRT work/),
    ).toBeInTheDocument();
    expect(screen.getByText('Your canvas is ready')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Export branded photo' }),
    ).toBeDisabled();
  });

  it('loads valid media, shows inline error for unsupported files, and supports select/remove/clear', async () => {
    const user = userEvent.setup();
    const { container } = render(<WatermarkStudioPage />);

    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    expect(mediaInput).not.toBeNull();

    const photo1 = new File(['p1'], 'before.png', { type: 'image/png' });
    const photo2 = new File(['p2'], 'after.jpg', { type: 'image/jpeg' });
    const unsupported = new File(['bad'], 'readme.txt', { type: 'text/plain' });

    fireEvent.change(mediaInput, {
      target: { files: [photo1, unsupported, photo2] },
    });

    expect(await screen.findByText('before.png')).toBeInTheDocument();
    expect(screen.getByText('after.jpg')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Skipped unsupported or unreadable file(s): readme.txt.',
    );

    const preview1 = screen.getByRole('button', { name: 'Preview before.png' });
    expect(preview1).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Preview after.jpg' }));
    expect(screen.getByRole('button', { name: 'Preview after.jpg' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: 'Remove after.jpg' }));
    expect(screen.queryByText('after.jpg')).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-2');

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByText('Your canvas is ready')).toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1');
  });

  it('uploads brand assets, toggles single/pattern icon mode, and preserves existing asset on invalid upload', async () => {
    const user = userEvent.setup();
    render(<WatermarkStudioPage />);

    const logoInput = document.getElementById(
      screen.getByText('Your logo').getAttribute('for')!,
    ) as HTMLInputElement;
    const iconInput = document.getElementById(
      screen.getByText('Watermark icon').getAttribute('for')!,
    ) as HTMLInputElement;

    const validLogo = new File(['logo'], 'clinic-logo.png', { type: 'image/png' });
    fireEvent.change(logoInput, { target: { files: [validLogo] } });
    expect(await screen.findByText('clinic-logo.png')).toBeInTheDocument();

    const badAsset = new File(['txt'], 'bad-logo.txt', { type: 'text/plain' });
    fireEvent.change(logoInput, { target: { files: [badAsset] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Unsupported brand asset');
    expect(screen.getByText('clinic-logo.png')).toBeInTheDocument();

    const validIcon = new File(['icon'], 'clinic-icon.svg', { type: 'image/svg+xml' });
    fireEvent.change(iconInput, { target: { files: [validIcon] } });
    expect(await screen.findByText('clinic-icon.svg')).toBeInTheDocument();

    expect(screen.getByRole('group', { name: 'Icon position' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Repeating pattern' }));
    expect(screen.queryByRole('group', { name: 'Icon position' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Single mark' }));
    expect(screen.getByRole('group', { name: 'Icon position' })).toBeInTheDocument();
  });

  it('exports branded photo as JPEG with #ffffff backdrop', async () => {
    const user = userEvent.setup();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { container } = render(<WatermarkStudioPage />);

    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File(['img'], 'patient.png', { type: 'image/png' })] },
    });

    await screen.findByText('patient.png');
    await user.selectOptions(screen.getByLabelText('Save photo as'), 'jpeg');
    await user.click(screen.getByRole('button', { name: 'Export branded photo' }));

    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));
    expect(mockCtx.fillStyle).toBe('#ffffff');
  });

  it('supports keyboard-operable video playback controls', async () => {
    const user = userEvent.setup();
    const playMock = vi.fn().mockResolvedValue(undefined);
    const pauseMock = vi.fn();

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 15, configurable: true },
          play: {
            value: async () => {
              await playMock();
              Object.defineProperty(el, 'paused', { value: false, configurable: true });
            },
          },
          pause: {
            value: () => {
              Object.defineProperty(el, 'paused', { value: true, configurable: true });
              pauseMock();
            },
          },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set() {
            queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const { container } = render(<WatermarkStudioPage />);
    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File(['vid'], 'clip.mp4', { type: 'video/mp4' })] },
    });

    const playBtn = await screen.findByRole('button', { name: 'Play' });
    expect(screen.getByRole('button', { name: 'Export branded photo' })).toBeDisabled();

    playBtn.focus();
    await user.keyboard('{Enter}');
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(pauseMock).toHaveBeenCalled();

    const seek = screen.getByLabelText('Video timeline') as HTMLInputElement;
    fireEvent.change(seek, { target: { value: '7' } });
    expect(seek.value).toBe('7');

    const muteBtn = screen.getByRole('button', { name: 'Mute' });
    await user.click(muteBtn);
    expect(screen.getByRole('button', { name: 'Unmute' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('registers dirty blocker, handles beforeunload, and revokes URLs on unmount', async () => {
    let blocker: (() => boolean) | null = null;
    const registerBlocker = vi.fn((fn: (() => boolean) | null) => {
      blocker = fn;
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    const { container, unmount } = render(
      <WatermarkStudioPage registerBlocker={registerBlocker} />,
    );

    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File(['img'], 'sample.png', { type: 'image/png' })] },
    });

    await screen.findByText('sample.png');
    expect(blocker).not.toBeNull();
    expect(blocker!()).toBe(false);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('sample.png')).toBeInTheDocument();

    const unloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-1');
  });

  it('handles photo export failure and error dismissal', async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(null);
    });

    const { container } = render(<WatermarkStudioPage />);
    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File(['img'], 'patient.png', { type: 'image/png' })] },
    });

    await screen.findByText('patient.png');
    await user.click(screen.getByRole('button', { name: 'Export branded photo' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to encode this image.');
    await user.click(screen.getByRole('button', { name: 'Dismiss export error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('wires brand asset removal, enable checkboxes, sliders, and 3x3 position grid', async () => {
    const user = userEvent.setup();
    render(<WatermarkStudioPage />);

    const logoInput = document.getElementById(
      screen.getByText('Your logo').getAttribute('for')!,
    ) as HTMLInputElement;
    fireEvent.change(logoInput, {
      target: { files: [new File(['logo'], 'clinic-logo.png', { type: 'image/png' })] },
    });
    await screen.findByText('clinic-logo.png');

    const logoCheckbox = screen.getByLabelText('Logo overlay') as HTMLInputElement;
    expect(logoCheckbox).toBeChecked();

    const logoSize = screen.getByLabelText('Logo size') as HTMLInputElement;
    fireEvent.change(logoSize, { target: { value: '35' } });
    expect(logoSize.value).toBe('35');

    const logoOpacity = screen.getByLabelText('Logo opacity') as HTMLInputElement;
    fireEvent.change(logoOpacity, { target: { value: '50' } });
    expect(logoOpacity.value).toBe('50');

    const topLeftBtn = screen.getByRole('button', { name: 'Place logo at Top left' });
    await user.click(topLeftBtn);
    expect(topLeftBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(logoCheckbox);
    expect(logoCheckbox).not.toBeChecked();
    expect(logoSize).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Remove logo' }));
    expect(screen.queryByText('clinic-logo.png')).not.toBeInTheDocument();
    expect(logoCheckbox).toBeDisabled();
  });

  it('handles video ended, play() rejection with dismissible error, and pauses video on item switch', async () => {
    const user = userEvent.setup();
    const playMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Playback blocked by browser'))
      .mockResolvedValue(undefined);
    const pauseMock = vi.fn();
    let videoEl: HTMLVideoElement | null = null;

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'video') {
        videoEl = el as HTMLVideoElement;
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 15, configurable: true },
          play: {
            value: async () => {
              await playMock();
              Object.defineProperty(el, 'paused', { value: false, configurable: true });
            },
          },
          pause: {
            value: () => {
              Object.defineProperty(el, 'paused', { value: true, configurable: true });
              pauseMock();
            },
          },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set() {
            queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const { container } = render(<WatermarkStudioPage />);
    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: {
        files: [
          new File(['vid'], 'clip.mp4', { type: 'video/mp4' }),
          new File(['img'], 'photo.png', { type: 'image/png' }),
        ],
      },
    });

    const playBtn = await screen.findByRole('button', { name: 'Play' });
    expect(screen.getByLabelText('Save photo as')).toBeDisabled();

    // First play() rejects -> shows dismissible preview error
    await user.click(playBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Playback blocked by browser');
    await user.click(screen.getByRole('button', { name: 'Dismiss preview error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Second play() succeeds -> ended event resets to Play
    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
    Object.defineProperty(videoEl!, 'paused', { value: true, configurable: true });
    fireEvent(videoEl!, new Event('ended'));
    expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument();

    // Switching to another item pauses the video
    await user.click(screen.getByRole('button', { name: 'Preview photo.png' }));
    expect(pauseMock).toHaveBeenCalled();
  });

  it('isolates SRT state per video, omits subtitle panel for photos, and works offline with zero network or storage', async () => {
    const user = userEvent.setup();
    let downloadedAnchor: HTMLAnchorElement | null = null;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        downloadedAnchor = this;
      });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const localStorageSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL');

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 20, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set() {
            queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const { container } = render(<WatermarkStudioPage />);
    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: {
        files: [
          new File(['v1'], 'first.mp4', { type: 'video/mp4' }),
          new File(['v2'], 'second.mp4', { type: 'video/mp4' }),
          new File(['img'], 'photo.png', { type: 'image/png' }),
        ],
      },
    });

    expect(await screen.findByRole('heading', { name: 'Subtitles (SRT)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download SRT' })).toBeDisabled();

    const srtInput = document.getElementById(
      screen.getByText('Import SRT file').getAttribute('for')!,
    ) as HTMLInputElement;

    const validSrt = new File(
      ['\uFEFF1\r\n00:00:01,000 --> 00:00:03,000\r\nسلام <b>clinic</b>\r\n'],
      'first.srt',
      { type: 'application/x-subrip' },
    );
    fireEvent.change(srtInput, { target: { files: [validSrt] } });

    expect(await screen.findByText('سلام <b>clinic</b>')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download SRT' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Download SRT' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(downloadedAnchor).not.toBeNull();
    expect(downloadedAnchor!.download).toBe('first.srt');
    const downloadedBlob = createObjectUrlSpy.mock.calls.at(-1)?.[0] as Blob;
    expect(downloadedBlob).toBeInstanceOf(Blob);
    expect(downloadedBlob.type).toContain('application/x-subrip');
    expect(await downloadedBlob.text()).toBe(
      '1\n00:00:01,000 --> 00:00:03,000\nسلام <b>clinic</b>\n',
    );

    // Switching to second video shows empty subtitle state
    await user.click(screen.getByRole('button', { name: 'Preview second.mp4' }));
    expect(screen.queryByText('سلام <b>clinic</b>')).not.toBeInTheDocument();
    expect(screen.getByText(/No subtitles loaded for this video yet/)).toBeInTheDocument();

    // Switching to photo omits subtitle panel completely
    await user.click(screen.getByRole('button', { name: 'Preview photo.png' }));
    expect(screen.queryByRole('heading', { name: 'Subtitles (SRT)' })).not.toBeInTheDocument();

    // Switching back to first video restores its cues
    await user.click(screen.getByRole('button', { name: 'Preview first.mp4' }));
    expect(screen.getByText('سلام <b>clinic</b>')).toBeInTheDocument();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorageSetSpy).not.toHaveBeenCalled();
  });

  it('preserves applied cues on partial-invalid cancel or all-invalid rejection, and applies valid cues on confirm', async () => {
    const user = userEvent.setup();

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 10, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set() {
            queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const { container } = render(<WatermarkStudioPage />);
    const mediaInput = container.querySelector('input[type="file"][multiple]') as HTMLInputElement;
    fireEvent.change(mediaInput, {
      target: { files: [new File(['v1'], 'clip.mp4', { type: 'video/mp4' })] },
    });

    await screen.findByRole('heading', { name: 'Subtitles (SRT)' });
    const srtInput = document.getElementById(
      screen.getByText('Import SRT file').getAttribute('for')!,
    ) as HTMLInputElement;

    // 1. Load initial valid SRT
    fireEvent.change(srtInput, {
      target: {
        files: [
          new File(['1\n00:00:01,000 --> 00:00:02,000\nInitial applied cue\n'], 'init.srt', {
            type: 'text/plain',
          }),
        ],
      },
    });
    expect(await screen.findByText('Initial applied cue')).toBeInTheDocument();

    // 2. All-invalid SRT -> rejected, initial cue untouched
    fireEvent.change(srtInput, {
      target: {
        files: [
          new File(['1\n00:00:05,000 --> 00:00:02,000\nBad time\n'], 'bad.srt', {
            type: 'text/plain',
          }),
        ],
      },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No valid subtitle cues found in "bad.srt".',
    );
    expect(screen.getByText('Block 1 (line 1, cue 1): End time must be after start time.')).toBeInTheDocument();
    expect(screen.getByText('Initial applied cue')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dismiss subtitle error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // 3. Partial-invalid SRT -> Cancel preserves initial cue
    const partialSrt = [
      '1',
      '00:00:01,000 --> 00:00:03,000',
      'Valid partial cue',
      '',
      '2',
      '00:00:08,000 --> 00:00:15,000',
      'Out of range cue',
    ].join('\n');
    fireEvent.change(srtInput, {
      target: { files: [new File([partialSrt], 'partial.srt', { type: 'text/plain' })] },
    });

    expect(await screen.findByRole('region', { name: 'Confirm SRT import' })).toBeInTheDocument();
    expect(screen.getByText(/Block 2 \(line 5, cue 2\): End time .* exceeds video duration/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('region', { name: 'Confirm SRT import' })).not.toBeInTheDocument();
    expect(screen.getByText('Initial applied cue')).toBeInTheDocument();

    // 4. Partial-invalid SRT -> Confirm applies valid cues only
    fireEvent.change(srtInput, {
      target: { files: [new File([partialSrt], 'partial.srt', { type: 'text/plain' })] },
    });
    await screen.findByRole('region', { name: 'Confirm SRT import' });
    await user.click(screen.getByRole('button', { name: 'Import valid cues only' }));

    expect(screen.getByText('Valid partial cue')).toBeInTheDocument();
    expect(screen.queryByText('Initial applied cue')).not.toBeInTheDocument();
  });

  it('supports cue add/edit/validate/apply/discard/split/merge/delete, seek-to-cue canvas sync, style controls, and collision warnings', async () => {
    const user = userEvent.setup();
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 20, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set() {
            queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    render(<WatermarkStudioPage />);

    const mediaInput = screen.getByLabelText('Drop photos and videos here');
    fireEvent.change(mediaInput, {
      target: { files: [new File(['vid'], 'review.mp4', { type: 'video/mp4' })] },
    });
    expect(await screen.findByRole('heading', { name: 'Subtitles (SRT)' })).toBeInTheDocument();

    // Add cue, edit text, validate invalid timestamp, then fix and apply
    await user.click(screen.getByRole('button', { name: 'Add cue' }));
    const textInput = await screen.findByLabelText('Text (Cue 1)');
    await user.clear(textInput);
    await user.type(textInput, 'First clinic caption');

    const startInput = screen.getByLabelText('Start (Cue 1)');
    await user.clear(startInput);
    await user.type(startInput, 'bad-time');
    expect(screen.getByText(/Use HH:MM:SS,mmm/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply edits' })).toBeDisabled();

    await user.clear(startInput);
    await user.type(startInput, '00:00:00,500');
    const endInput = screen.getByLabelText('End (Cue 1)');
    await user.clear(endInput);
    await user.type(endInput, '00:00:02,500');

    await user.click(screen.getByRole('button', { name: 'Apply edits' }));
    expect(screen.getByRole('button', { name: 'Apply edits' })).toBeDisabled();

    // Split cue -> Merge next -> Discard edits restores applied single cue
    await user.click(screen.getByRole('button', { name: 'Split cue 1' }));
    expect(screen.getByLabelText('Text (Cue 2)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Merge cue 1 with next' }));
    expect(screen.queryByLabelText('Text (Cue 2)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard edits' }));

    // Seek to cue 1 -> PreviewStage renders active cue via fillText
    const fillTextSpy = mockCtx.fillText as ReturnType<typeof vi.fn>;
    fillTextSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Seek to cue 1' }));
    await waitFor(() => {
      expect(fillTextSpy).toHaveBeenCalledWith('First clinic caption', expect.any(Number), expect.any(Number));
    });

    // Toggle Show subtitles off -> fillText stops being called while Download SRT stays enabled
    await user.click(screen.getByRole('checkbox', { name: /Show subtitles/i }));
    fillTextSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Seek to cue 1' }));
    await waitFor(() => {
      expect(mockCtx.drawImage).toHaveBeenCalled();
    });
    expect(fillTextSpy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Download SRT' })).toBeEnabled();

    // Re-enable Show subtitles and place logo at bottom center -> watermark collision warning appears under Subtitle warnings
    await user.click(screen.getByRole('checkbox', { name: /Show subtitles/i }));
    const logoInput = document.querySelectorAll('input[type="file"]')[1] as HTMLInputElement;
    fireEvent.change(logoInput, {
      target: { files: [new File(['logo'], 'logo.png', { type: 'image/png' })] },
    });
    await user.click(await screen.findByRole('button', { name: /Place logo at bottom center/i }));
    expect(await screen.findByText(/Subtitle warnings \(/)).toBeInTheDocument();
    expect(screen.getByText(/overlaps your logo watermark/i)).toBeInTheDocument();

    // Style control + Reset style + Delete cue
    await user.click(screen.getByRole('button', { name: 'Top' }));
    expect(screen.queryByText(/overlaps your logo watermark/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reset style' }));
    expect(await screen.findByText(/overlaps your logo watermark/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete cue 1' }));
    await user.click(screen.getByRole('button', { name: 'Apply edits' }));
    expect(screen.queryByLabelText('Text (Cue 1)')).not.toBeInTheDocument();
  });

  it('rejects unsupported explicit video format before recording, freezes snapshot during export, and announces Download started', async () => {
    const user = userEvent.setup();
    const OriginalMediaRecorder = globalThis.MediaRecorder;
    const originalCaptureStream = HTMLCanvasElement.prototype.captureStream;

    HTMLCanvasElement.prototype.captureStream = vi.fn(
      () =>
        ({
          getTracks: () => [{ stop: vi.fn() }],
          addTrack: vi.fn(),
        }) as unknown as MediaStream,
    );

    let stopRecorder!: () => void;
    let recorderConstructCount = 0;
    const recorderOptionsList: MediaRecorderOptions[] = [];

    class MockMediaRecorder {
      static isTypeSupported = (mime: string) => mime.startsWith('video/webm');
      mimeType = 'video/webm;codecs=vp9,opus';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;

      constructor(_stream: MediaStream, options: MediaRecorderOptions = {}) {
        recorderConstructCount += 1;
        recorderOptionsList.push(options);
      }
      start() {
        this.state = 'recording';
        stopRecorder = () => {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['vid'], { type: this.mimeType }) });
          this.onstop?.();
        };
      }
      stop() {
        stopRecorder();
      }
    }
    vi.stubGlobal('MediaRecorder', MockMediaRecorder);

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 4, configurable: true },
          currentTime: { value: 0.5, writable: true, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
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

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      render(<WatermarkStudioPage />);
      const mediaInput = screen.getByLabelText('Drop photos and videos here');
      fireEvent.change(mediaInput, {
        target: {
          files: [
            new File(['v1'], 'first.mp4', { type: 'video/mp4' }),
            new File(['v2'], 'second.mp4', { type: 'video/mp4' }),
          ],
        },
      });

      expect(await screen.findByText('Target: first.mp4')).toBeInTheDocument();
      expect(screen.getByText(/Keep this tab visible during video export/i)).toBeInTheDocument();

      // Add and apply cue active at 0.5s, then add an unapplied cue edit -> notice appears
      await user.click(screen.getByRole('button', { name: 'Add cue' }));
      await user.clear(await screen.findByLabelText('Text (Cue 1)'));
      await user.type(screen.getByLabelText('Text (Cue 1)'), 'Burned caption');
      await user.click(screen.getByRole('button', { name: 'Apply edits' }));
      expect(screen.getByText(/Burned-in subtitles: On \(1 applied cue\)/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Add cue' }));
      expect(
        screen.getByText(/Unapplied cue edits are excluded/i),
      ).toBeInTheDocument();

      // Unsupported MP4 format stops before creating MediaRecorder
      await user.selectOptions(screen.getByLabelText('Video format'), 'mp4');
      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /MP4 export is not supported.*Choose WebM or Automatic/i,
      );
      expect(recorderConstructCount).toBe(0);

      // Select Automatic + 16 Mbps bitrate and start export
      await user.selectOptions(screen.getByLabelText('Video format'), 'auto');
      await user.selectOptions(screen.getByLabelText('Video quality'), '16');
      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      await waitFor(() => expect(recorderConstructCount).toBe(1));
      expect(recorderOptionsList[0].videoBitsPerSecond).toBe(16_000_000);

      // Toggling Show subtitles off mid-export does NOT alter the frozen snapshot
      const fillTextSpy = mockCtx.fillText as ReturnType<typeof vi.fn>;
      fillTextSpy.mockClear();
      expect(screen.queryByText(/Download started:/i)).not.toBeInTheDocument();
      await user.click(screen.getByRole('checkbox', { name: /Show subtitles/i }));
      expect(screen.getByText(/Burned-in subtitles: Off/i)).toBeInTheDocument();

      // Finish recording -> Download started with actual format and frozen burned-in caption
      stopRecorder();
      expect(
        await screen.findByText(/Download started: first-watermarked\.webm \(video\/webm;codecs=vp9,opus\)/i),
      ).toBeInTheDocument();
      expect(fillTextSpy).toHaveBeenCalledWith('Burned caption', expect.any(Number), expect.any(Number));
      expect(clickSpy).toHaveBeenCalledTimes(1);

      // Second export with Show subtitles already off omits fillText
      fillTextSpy.mockClear();
      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      await waitFor(() => expect(recorderConstructCount).toBe(2));
      stopRecorder();
      await screen.findByText(/Download started: first-watermarked\.webm/i);
      expect(fillTextSpy).not.toHaveBeenCalled();
    } finally {
      vi.stubGlobal('MediaRecorder', OriginalMediaRecorder);
      HTMLCanvasElement.prototype.captureStream = originalCaptureStream;
    }
  });

  it('cancels an active export, rejects delayed completion without download, preserves cues for retry, and stops on session invalidation', async () => {
    const user = userEvent.setup();
    const OriginalMediaRecorder = globalThis.MediaRecorder;
    const originalCaptureStream = HTMLCanvasElement.prototype.captureStream;

    HTMLCanvasElement.prototype.captureStream = vi.fn(
      () =>
        ({
          getTracks: () => [{ stop: vi.fn() }],
          addTrack: vi.fn(),
        }) as unknown as MediaStream,
    );

    let delayedStop!: () => void;
    let recorderCount = 0;

    class CancellableMediaRecorder {
      static isTypeSupported = (mime: string) => mime.startsWith('video/webm');
      mimeType = 'video/webm;codecs=vp9,opus';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;

      constructor() {
        recorderCount += 1;
      }
      start() {
        this.state = 'recording';
        delayedStop = () => {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['vid'], { type: this.mimeType }) });
          this.onstop?.();
        };
      }
      stop() {
        this.state = 'inactive';
      }
    }
    vi.stubGlobal('MediaRecorder', CancellableMediaRecorder);

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = OriginalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 1280, configurable: true },
          videoHeight: { value: 720, configurable: true },
          duration: { value: 4, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set(val: string) {
            if (val) queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      const { rerender } = render(<WatermarkStudioPage isReauthenticating={false} />);
      fireEvent.change(screen.getByLabelText('Drop photos and videos here'), {
        target: { files: [new File(['v1'], 'clip.mp4', { type: 'video/mp4' })] },
      });
      await screen.findByText('Target: clip.mp4');

      // Apply a cue and start export
      await user.click(screen.getByRole('button', { name: 'Add cue' }));
      await user.clear(await screen.findByLabelText('Text (Cue 1)'));
      await user.type(screen.getByLabelText('Text (Cue 1)'), 'Retained cue');
      await user.click(screen.getByRole('button', { name: 'Apply edits' }));

      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      await waitFor(() => expect(recorderCount).toBe(1));
      const cancelBtn = await screen.findByRole('button', { name: 'Cancel export' });

      // Cancel export -> delayed recorder completion produces NO download
      await user.click(cancelBtn);
      delayedStop();
      expect(await screen.findByText(/Video export cancelled/i)).toBeInTheDocument();
      expect(clickSpy).not.toHaveBeenCalled();
      expect(screen.queryByText(/Download started:/i)).not.toBeInTheDocument();
      expect(screen.getByDisplayValue('Retained cue')).toBeInTheDocument();

      // Retry succeeds
      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      await waitFor(() => expect(recorderCount).toBe(2));

      // Session invalidation mid-export stops job with no stale download, preserves draft for same admin
      rerender(<WatermarkStudioPage isReauthenticating={true} />);
      delayedStop();
      expect(await screen.findByText(/Session expired\. Active export stopped/i)).toBeInTheDocument();
      expect(clickSpy).not.toHaveBeenCalled();

      rerender(<WatermarkStudioPage isReauthenticating={false} />);
      expect(screen.getByDisplayValue('Retained cue')).toBeInTheDocument();
      await user.click(await screen.findByRole('button', { name: 'Export branded video' }));
      await waitFor(() => expect(recorderCount).toBe(3));
      delayedStop();
      expect(await screen.findByText(/Download started: clip-watermarked\.webm/i)).toBeInTheDocument();
      expect(clickSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal('MediaRecorder', OriginalMediaRecorder);
      HTMLCanvasElement.prototype.captureStream = originalCaptureStream;
    }
  });
});
