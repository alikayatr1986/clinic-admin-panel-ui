import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  MediaItem,
  VideoSubtitleState,
} from '../../types/watermark-studio.types';
import { DEFAULT_SUBTITLE_STYLE } from '../../utils/compositor.utils';
import { cuesToDrafts } from '../../utils/srt.utils';
import { toSubtitleSegments } from '../../utils/subtitle-providers.utils';
import { SubtitlePanel } from './SubtitlePanel';

function makeVideoItem(overrides?: Partial<MediaItem>): MediaItem {
  return {
    id: 'video-1',
    file: new File(['vid'], 'procedure.mp4', { type: 'video/mp4' }),
    url: 'blob:video-1',
    kind: 'video',
    element: document.createElement('video'),
    width: 1280,
    height: 720,
    duration: 30,
    ...overrides,
  };
}

function makeSubtitleState(
  overrides?: Partial<VideoSubtitleState>,
): VideoSubtitleState {
  const cues = overrides?.cues ?? [];
  return {
    cues,
    draftCues: overrides?.draftCues ?? cuesToDrafts(cues),
    draftErrors: {},
    style: DEFAULT_SUBTITLE_STYLE,
    enabled: true,
    hasUnsavedEdits: false,
    sourceFilename: null,
    warnings: [],
    qualityWarnings: [],
    importErrors: [],
    pendingImport: null,
    errorMessage: null,
    ...overrides,
  };
}

describe('SubtitlePanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders plain-text cues safely and allows Download SRT even when enabled is false', async () => {
    const user = userEvent.setup();
    const onDownloadSrt = vi.fn();

    const { container } = render(
      <SubtitlePanel
        videoItem={makeVideoItem()}
        subtitleState={makeSubtitleState({
          enabled: false,
          sourceFilename: 'captions.srt',
          cues: toSubtitleSegments([
            {
              id: 'c1',
              startMs: 500,
              endMs: 2500,
              text: '<script>window.__xss = true;</script>\n<b>Plain</b>',
            },
          ]),
        })}
        onImportSrt={vi.fn()}
        onConfirmImport={vi.fn()}
        onCancelImport={vi.fn()}
        onDownloadSrt={onDownloadSrt}
        onDismissError={vi.fn()}
      />,
    );

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText(/<script>window.__xss = true;<\/script>/)).toBeInTheDocument();

    const downloadBtn = screen.getByRole('button', { name: 'Download SRT' });
    expect(downloadBtn).toBeEnabled();
    await user.click(downloadBtn);
    expect(onDownloadSrt).toHaveBeenCalledTimes(1);
  });

  it('shows unsaved-edits confirmation and wires confirm/cancel callbacks', async () => {
    const user = userEvent.setup();
    const onConfirmImport = vi.fn();
    const onCancelImport = vi.fn();

    render(
      <SubtitlePanel
        videoItem={makeVideoItem()}
        subtitleState={makeSubtitleState({
          hasUnsavedEdits: true,
          cues: toSubtitleSegments([
            { id: 'old-1', startMs: 0, endMs: 1000, text: 'Existing draft' },
          ]),
          pendingImport: {
            videoId: 'video-1',
            filename: 'replacement.srt',
            cues: toSubtitleSegments([{ id: 'new-1', startMs: 0, endMs: 2000, text: 'New cue' }]),
            errors: [],
            warnings: [],
            requiresUnsavedConfirmation: true,
            hasPartialErrors: false,
          },
        })}
        onImportSrt={vi.fn()}
        onConfirmImport={onConfirmImport}
        onCancelImport={onCancelImport}
        onDownloadSrt={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/This video has unsaved subtitle edits/),
    ).toBeInTheDocument();
    expect(screen.getByText('Existing draft')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancelImport).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Replace existing cues' }),
    );
    expect(onConfirmImport).toHaveBeenCalledTimes(1);
  });

  it('forwards selected .srt file and displays overlap warnings', () => {
    const onImportSrt = vi.fn();

    const { container } = render(
      <SubtitlePanel
        videoItem={makeVideoItem()}
        subtitleState={makeSubtitleState({
          cues: toSubtitleSegments([
            { id: 'c1', startMs: 0, endMs: 3000, text: 'First' },
            { id: 'c2', startMs: 2000, endMs: 4000, text: 'Second' },
          ]),
          warnings: [
            {
              previousCueNumber: 1,
              currentCueNumber: 2,
              previousEndMs: 3000,
              currentStartMs: 2000,
              message: 'Cue 2 (00:00:02,000) overlaps Cue 1 (ends 00:00:03,000).',
            },
          ],
        })}
        onImportSrt={onImportSrt}
        onConfirmImport={vi.fn()}
        onCancelImport={vi.fn()}
        onDownloadSrt={vi.fn()}
        onDismissError={vi.fn()}
      />,
    );

    expect(screen.getByRole('status', { name: 'Subtitle review warnings' })).toHaveTextContent(
      'Overlap warnings (1)',
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const srtFile = new File(['1\n00:00:00,000 --> 00:00:01,000\nHi\n'], 'test.srt', {
      type: 'application/x-subrip',
    });
    fireEvent.change(fileInput, { target: { files: [srtFile] } });
    expect(onImportSrt).toHaveBeenCalledWith(srtFile);
  });
});
