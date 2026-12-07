import { useCallback, useEffect, useRef, useState } from 'react';
import { Image as ImageIcon, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { PreviewStageProps } from '../../types/watermark-studio.types';
import { drawComposite } from '../../utils/compositor.utils';
import { formatTime } from '../../utils/media-loader.utils';

export function PreviewStage({
  selectedItem,
  logo,
  icon,
  logoSettings,
  iconSettings,
  exportFormat,
  subtitleState,
  seekRequest,
  onPreviewError,
}: PreviewStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const hasReportedPreviewErrorRef = useRef(false);
  const scheduleRenderRef = useRef<() => void>(() => {});
  const lastHandledSeekIdRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    hasReportedPreviewErrorRef.current = false;
  }, [selectedItem, icon, iconSettings, logo, logoSettings, exportFormat, subtitleState]);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !selectedItem) return;

    const stageWidth = stage.clientWidth || 640;
    const maxWidth = Math.max(160, stageWidth - 32);
    const maxHeight = typeof window !== 'undefined' && window.innerWidth <= 750 ? 360 : 520;
    const scale = Math.min(
      maxWidth / Math.max(1, selectedItem.width),
      maxHeight / Math.max(1, selectedItem.height),
      1,
    );
    const width = Math.max(1, Math.round(selectedItem.width * scale));
    const height = Math.max(1, Math.round(selectedItem.height * scale));
    const dpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      2,
    );

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    try {
      const videoTimeMs =
        selectedItem.kind === 'video'
          ? Math.round(
              (Number.isFinite((selectedItem.element as HTMLVideoElement).currentTime)
                ? (selectedItem.element as HTMLVideoElement).currentTime
                : 0) * 1000,
            )
          : 0;
      drawComposite(ctx, {
        item: selectedItem,
        width,
        height,
        icon,
        iconSettings,
        logo,
        logoSettings,
        jpegBackground: exportFormat === 'jpeg',
        subtitles:
          selectedItem.kind === 'video' && subtitleState
            ? {
                cues: subtitleState.cues,
                style: subtitleState.style,
                enabled: subtitleState.enabled,
                timeMs: videoTimeMs,
              }
            : undefined,
      });
    } catch {
      if (!hasReportedPreviewErrorRef.current) {
        hasReportedPreviewErrorRef.current = true;
        onPreviewError?.('Could not preview one of your watermark files.');
      }
    }
  }, [
    selectedItem,
    icon,
    iconSettings,
    logo,
    logoSettings,
    exportFormat,
    subtitleState,
    onPreviewError,
  ]);

  const scheduleRender = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      renderFrame();
      if (selectedItem?.kind === 'video') {
        const video = selectedItem.element as HTMLVideoElement;
        if (!video.paused && !video.ended) {
          scheduleRender();
        }
      }
    });
  }, [renderFrame, selectedItem]);

  useEffect(() => {
    scheduleRenderRef.current = scheduleRender;
    scheduleRender();
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleRender]);

  useEffect(() => {
    const handleResize = () => scheduleRenderRef.current();
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      observer = new ResizeObserver(handleResize);
      observer.observe(stageRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (selectedItem?.kind !== 'video') {
      setIsPlaying(false);
      setIsMuted(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    const video = selectedItem.element as HTMLVideoElement;
    const syncState = () => {
      setIsPlaying(!video.paused && !video.ended);
      setIsMuted(video.muted);
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      setDuration(
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : selectedItem.duration,
      );
    };

    syncState();

    const onPlay = () => {
      syncState();
      scheduleRenderRef.current();
    };
    const onPauseOrEnd = () => {
      syncState();
      scheduleRenderRef.current();
    };
    const onSeeked = () => {
      syncState();
      scheduleRenderRef.current();
    };
    const onTimeUpdate = () => {
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      if (video.paused) {
        scheduleRenderRef.current();
      }
    };
    const onVolumeChange = () => {
      setIsMuted(video.muted);
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPauseOrEnd);
    video.addEventListener('ended', onPauseOrEnd);
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('volumechange', onVolumeChange);

    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPauseOrEnd);
      video.removeEventListener('ended', onPauseOrEnd);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('volumechange', onVolumeChange);
    };
  }, [selectedItem]);

  useEffect(() => {
    if (
      !seekRequest ||
      seekRequest.id === lastHandledSeekIdRef.current ||
      !Number.isFinite(seekRequest.timeMs) ||
      selectedItem?.kind !== 'video' ||
      selectedItem.id !== seekRequest.videoId
    ) {
      return;
    }
    lastHandledSeekIdRef.current = seekRequest.id;
    const video = selectedItem.element as HTMLVideoElement;
    const nextTimeSec = Math.max(0, seekRequest.timeMs / 1000);
    video.currentTime = nextTimeSec;
    setCurrentTime(nextTimeSec);
    scheduleRenderRef.current();
  }, [seekRequest, selectedItem]);

  async function handleTogglePlay() {
    if (selectedItem?.kind !== 'video') return;
    const video = selectedItem.element as HTMLVideoElement;
    if (video.paused || video.ended) {
      try {
        await video.play();
        setIsPlaying(true);
        scheduleRender();
      } catch (error) {
        onPreviewError?.(
          error instanceof Error ? error.message : 'Unable to play this video.',
        );
      }
    } else {
      video.pause();
      setIsPlaying(false);
      scheduleRender();
    }
  }

  function handleSeek(nextTime: number) {
    if (selectedItem?.kind !== 'video') return;
    const video = selectedItem.element as HTMLVideoElement;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
    scheduleRender();
  }

  function handleToggleMute() {
    if (selectedItem?.kind !== 'video') return;
    const video = selectedItem.element as HTMLVideoElement;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle asChild>
            <h2>Live preview</h2>
          </CardTitle>
          <span className="text-xs text-muted-foreground">
            {selectedItem
              ? `${selectedItem.width} × ${selectedItem.height} px`
              : 'No media selected'}
          </span>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          ref={stageRef}
          className="flex min-h-80 items-center justify-center overflow-hidden rounded-xl border bg-slate-50 p-4 sm:min-h-[420px]"
        >
          {selectedItem ? (
            <canvas
              ref={canvasRef}
              role="img"
              aria-label={`Preview of ${selectedItem.file.name} with watermark`}
              className="max-w-full rounded-md shadow-md"
            />
          ) : (
            <div className="max-w-xs space-y-2 py-8 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-xl border bg-white text-muted-foreground shadow-xs">
                <ImageIcon aria-hidden="true" className="size-6" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                Your canvas is ready
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Add a photo or video from your device, then upload your logo or watermark icon to preview it here.
              </p>
            </div>
          )}
        </div>

        {selectedItem?.kind === 'video' && (
          <div
            className="flex flex-wrap items-center gap-3 rounded-lg border bg-slate-50/70 p-3"
            aria-label="Video playback controls"
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleTogglePlay()}
            >
              {isPlaying ? (
                <>
                  <Pause aria-hidden="true" className="size-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play aria-hidden="true" className="size-3.5" />
                  Play
                </>
              )}
            </Button>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 1}
              step={0.01}
              value={Math.min(currentTime, duration > 0 ? duration : 1)}
              aria-label="Video timeline"
              onChange={(event) => handleSeek(Number(event.target.value))}
              className="min-w-32 flex-1 accent-primary"
            />
            <output className="text-xs font-medium tabular-nums text-muted-foreground">
              {formatTime(currentTime)} / {formatTime(duration)}
            </output>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={isMuted}
              onClick={handleToggleMute}
            >
              {isMuted ? (
                <>
                  <VolumeX aria-hidden="true" className="size-3.5" />
                  Unmute
                </>
              ) : (
                <>
                  <Volume2 aria-hidden="true" className="size-3.5" />
                  Mute
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
