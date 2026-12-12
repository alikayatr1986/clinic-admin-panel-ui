import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExperimentalSubtitleCue } from '../types/watermark-studio.types';
import type {
  ActiveVideoExportJob,
  BrandAsset,
  CueDraft,
  IconSettings,
  LogoSettings,
  MediaItem,
  PhotoExportFormat,
  SeekRequest,
  SubtitleStyle,
  VideoExportBitrateMbps,
  VideoExportFormat,
  VideoExportSnapshot,
  VideoExportStage,
  VideoSubtitleState,
} from '../types/watermark-studio.types';
import {
  ExportCancelledError,
  exportBrandedVideo,
} from '../utils/video-export.utils';
import {
  loadBrandAsset,
  loadMediaFiles,
  revokeBrandAsset,
  revokeMediaItem,
} from '../utils/media-loader.utils';
import {
  DEFAULT_SUBTITLE_STYLE,
  exportBrandedPhoto,
  measureSubtitleCollisions,
  sanitizeBaseFilename,
  triggerBlobDownload,
} from '../utils/compositor.utils';
import {
  createNewCueDraft,
  cuesToDrafts,
  mergeAdjacentCues,
  serializeSrt,
  splitCueAtMidpoint,
  validateCueDrafts,
} from '../utils/srt.utils';
import { ManualSrtProvider, toSubtitleSegments } from '../utils/subtitle-providers.utils';

const DEFAULT_LOGO_SETTINGS: LogoSettings = {
  enabled: false,
  size: 20,
  opacity: 85,
  position: 'bottom-right',
};

const DEFAULT_ICON_SETTINGS: IconSettings = {
  enabled: false,
  size: 16,
  opacity: 20,
  position: 'center',
  mode: 'single',
};

const EMPTY_SUBTITLE_STATE: VideoSubtitleState = {
  cues: [],
  draftCues: [],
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
};

export function useWatermarkStudio(
  registerBlocker?: (blocker: (() => boolean) | null) => void,
  isReauthenticating = false,
) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [logo, setLogo] = useState<BrandAsset | null>(null);
  const [icon, setIcon] = useState<BrandAsset | null>(null);
  const [logoSettings, setLogoSettings] = useState<LogoSettings>(DEFAULT_LOGO_SETTINGS);
  const [iconSettings, setIconSettings] = useState<IconSettings>(DEFAULT_ICON_SETTINGS);
  const [exportFormat, setExportFormat] = useState<PhotoExportFormat>('png');
  const [videoFormat, setVideoFormat] = useState<VideoExportFormat>('auto');
  const [videoBitrateMbps, setVideoBitrateMbps] = useState<VideoExportBitrateMbps>(8);
  const [videoExportStage, setVideoExportStage] = useState<VideoExportStage>('idle');
  const [videoExportProgress, setVideoExportProgress] = useState(0);
  const [videoExportNotice, setVideoExportNotice] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isAddingMedia, setIsAddingMedia] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [subtitleStates, setSubtitleStates] = useState<Record<string, VideoSubtitleState>>({});
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);

  const itemsRef = useRef<MediaItem[]>(items);
  const logoRef = useRef<BrandAsset | null>(logo);
  const iconRef = useRef<BrandAsset | null>(icon);
  const subtitleStatesRef = useRef<Record<string, VideoSubtitleState>>(subtitleStates);
  const logoReqRef = useRef(0);
  const iconReqRef = useRef(0);
  const srtReqMapRef = useRef<Record<string, number>>({});
  const seekSeqRef = useRef(0);
  const jobSeqRef = useRef(0);
  const workspaceEpochRef = useRef(0);
  const activeJobRef = useRef<ActiveVideoExportJob | null>(null);
  const exportingRef = useRef(false);
  const mountedRef = useRef(true);

  itemsRef.current = items;
  logoRef.current = logo;
  iconRef.current = icon;
  subtitleStatesRef.current = subtitleStates;

  const selectedItem = useMemo(
    () => items.find((item) => item.id === selectedId) ?? null,
    [items, selectedId],
  );

  const selectedSubtitleState = useMemo(() => {
    if (!selectedItem || selectedItem.kind !== 'video') {
      return EMPTY_SUBTITLE_STATE;
    }
    return subtitleStates[selectedItem.id] ?? EMPTY_SUBTITLE_STATE;
  }, [selectedItem, subtitleStates]);

  const selectedSubtitleWarnings = useMemo(() => {
    if (!selectedItem || selectedItem.kind !== 'video') {
      return [];
    }
    if (!selectedSubtitleState.enabled) {
      return selectedSubtitleState.qualityWarnings;
    }
    const collisionWarnings = measureSubtitleCollisions({
      item: selectedItem,
      cues: selectedSubtitleState.cues,
      style: selectedSubtitleState.style,
      icon,
      iconSettings,
      logo,
      logoSettings,
    });
    return [...selectedSubtitleState.qualityWarnings, ...collisionWarnings];
  }, [
    selectedItem,
    selectedSubtitleState.enabled,
    selectedSubtitleState.cues,
    selectedSubtitleState.style,
    selectedSubtitleState.qualityWarnings,
    icon,
    iconSettings,
    logo,
    logoSettings,
  ]);

  const isDirty = items.length > 0 || logo !== null || icon !== null || isExporting;

  const invalidateActiveExport = useCallback((notice?: string) => {
    const job = activeJobRef.current;
    if (job) {
      // Mark cancelled and clear activeJobRef BEFORE aborting/cleaning up resources.
      job.cancelled = true;
      activeJobRef.current = null;
      job.controller.abort();
    }
    exportingRef.current = false;
    if (mountedRef.current) {
      setIsExporting(false);
      setVideoExportStage('idle');
      setVideoExportProgress(0);
      if (notice !== undefined) {
        setVideoExportNotice(notice);
      }
    }
  }, []);

  const releaseAllResources = useCallback(() => {
    for (const item of itemsRef.current) {
      revokeMediaItem(item);
    }
    itemsRef.current = [];
    revokeBrandAsset(logoRef.current);
    logoRef.current = null;
    revokeBrandAsset(iconRef.current);
    iconRef.current = null;
  }, []);

  const clearWorkspace = useCallback(() => {
    workspaceEpochRef.current += 1;
    invalidateActiveExport();
    releaseAllResources();
    setItems([]);
    setSelectedId(null);
    setLogo(null);
    setIcon(null);
    setLogoSettings(DEFAULT_LOGO_SETTINGS);
    setIconSettings(DEFAULT_ICON_SETTINGS);
    setMediaError(null);
    setAssetError(null);
    setExportError(null);
    setVideoExportNotice(null);
    subtitleStatesRef.current = {};
    setSubtitleStates({});
    setSeekRequest(null);
  }, [invalidateActiveExport, releaseAllResources]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      workspaceEpochRef.current += 1;
      invalidateActiveExport();
      releaseAllResources();
    };
  }, [invalidateActiveExport, releaseAllResources]);

  useEffect(() => {
    if (isReauthenticating && activeJobRef.current) {
      invalidateActiveExport(
        'Session expired. Active export stopped; sign in as the same admin to keep your workspace.',
      );
    }
  }, [isReauthenticating, invalidateActiveExport]);

  useEffect(() => {
    if (!registerBlocker) return;
    registerBlocker(
      isDirty
        ? () => {
            const confirmed = window.confirm(
              isExporting
                ? 'A video export is in progress. Leaving will stop the export and clear your local workspace. Continue?'
                : 'You have loaded media or brand assets in Watermark Studio. Leaving will clear your local workspace. Continue?',
            );
            if (confirmed) {
              clearWorkspace();
            }
            return confirmed;
          }
        : null,
    );
    return () => {
      registerBlocker(null);
    };
  }, [isDirty, isExporting, registerBlocker, clearWorkspace]);

  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isDirty]);

  const addFiles = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    const epoch = workspaceEpochRef.current;
    setIsAddingMedia(true);
    try {
      const { added, rejectedNames } = await loadMediaFiles(fileArray);
      if (!mountedRef.current || workspaceEpochRef.current !== epoch) {
        for (const item of added) revokeMediaItem(item);
        return;
      }

      if (added.length > 0) {
        setItems((prev) => [...prev, ...added]);
        setSelectedId((prevSelected) => prevSelected ?? added[0].id);
      }

      if (rejectedNames.length > 0) {
        const list = rejectedNames.join(', ');
        setMediaError(
          added.length > 0
            ? `Skipped unsupported or unreadable file(s): ${list}.`
            : `Could not open selected file(s): ${list}. Choose JPEG, PNG, WebP, MP4, WebM, or MOV files.`,
        );
      } else {
        setMediaError(null);
      }
    } finally {
      if (mountedRef.current) {
        setIsAddingMedia(false);
      }
    }
  }, []);

  const selectItem = useCallback(
    (id: string) => {
      if (id === selectedId) return;
      const current = itemsRef.current.find((item) => item.id === selectedId);
      if (current?.kind === 'video') {
        const video = current.element as HTMLVideoElement;
        if (typeof video.pause === 'function') video.pause();
      }
      setSelectedId(id);
      setExportError(null);
      setVideoExportNotice(null);
    },
    [selectedId],
  );

  const removeItem = useCallback((id: string) => {
    const currentItems = itemsRef.current;
    const idx = currentItems.findIndex((item) => item.id === id);
    if (idx === -1) return;

    if (activeJobRef.current?.mediaId === id) {
      invalidateActiveExport('Export stopped because the selected video was removed.');
    }

    revokeMediaItem(currentItems[idx]);
    const next = [...currentItems.slice(0, idx), ...currentItems.slice(idx + 1)];
    itemsRef.current = next;
    setItems(next);
    setSelectedId((prevSelected) =>
      prevSelected === id
        ? (next[Math.min(idx, next.length - 1)]?.id ?? null)
        : prevSelected,
    );
    setSubtitleStates((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      subtitleStatesRef.current = copy;
      return copy;
    });
    setExportError(null);
  }, [invalidateActiveExport]);

  const clearAll = useCallback(() => {
    workspaceEpochRef.current += 1;
    invalidateActiveExport();
    for (const item of itemsRef.current) {
      revokeMediaItem(item);
    }
    itemsRef.current = [];
    setItems([]);
    setSelectedId(null);
    setSeekRequest(null);
    subtitleStatesRef.current = {};
    setSubtitleStates({});
    setMediaError(null);
    setExportError(null);
    setVideoExportNotice(null);
  }, [invalidateActiveExport]);

  const uploadLogo = useCallback(async (file: File) => {
    const reqId = ++logoReqRef.current;
    try {
      const nextAsset = await loadBrandAsset(file);
      if (!mountedRef.current || reqId !== logoReqRef.current) {
        revokeBrandAsset(nextAsset);
        return;
      }
      revokeBrandAsset(logoRef.current);
      logoRef.current = nextAsset;
      setLogo(nextAsset);
      setLogoSettings((prev) => ({ ...prev, enabled: true }));
      setAssetError(null);
    } catch (error) {
      if (mountedRef.current && reqId === logoReqRef.current) {
        setAssetError(
          error instanceof Error ? error.message : 'This logo image could not be opened.',
        );
      }
    }
  }, []);

  const removeLogo = useCallback(() => {
    ++logoReqRef.current;
    revokeBrandAsset(logoRef.current);
    logoRef.current = null;
    setLogo(null);
    setLogoSettings((prev) => ({ ...prev, enabled: false }));
  }, []);

  const uploadIcon = useCallback(async (file: File) => {
    const reqId = ++iconReqRef.current;
    try {
      const nextAsset = await loadBrandAsset(file);
      if (!mountedRef.current || reqId !== iconReqRef.current) {
        revokeBrandAsset(nextAsset);
        return;
      }
      revokeBrandAsset(iconRef.current);
      iconRef.current = nextAsset;
      setIcon(nextAsset);
      setIconSettings((prev) => ({ ...prev, enabled: true }));
      setAssetError(null);
    } catch (error) {
      if (mountedRef.current && reqId === iconReqRef.current) {
        setAssetError(
          error instanceof Error ? error.message : 'This watermark icon could not be opened.',
        );
      }
    }
  }, []);

  const removeIcon = useCallback(() => {
    ++iconReqRef.current;
    revokeBrandAsset(iconRef.current);
    iconRef.current = null;
    setIcon(null);
    setIconSettings((prev) => ({ ...prev, enabled: false }));
  }, []);

  const updateLogoSettings = useCallback((patch: Partial<LogoSettings>) => {
    setLogoSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateIconSettings = useCallback((patch: Partial<IconSettings>) => {
    setIconSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const exportPhoto = useCallback(async () => {
    const current = itemsRef.current.find((item) => item.id === selectedId);
    if (!current || current.kind !== 'image' || exportingRef.current) return;

    const epoch = workspaceEpochRef.current;
    exportingRef.current = true;
    setIsExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await exportBrandedPhoto({
        item: current,
        format: exportFormat,
        icon: iconRef.current,
        iconSettings,
        logo: logoRef.current,
        logoSettings,
      });
      if (!mountedRef.current || workspaceEpochRef.current !== epoch) return;
      triggerBlobDownload(blob, filename);
    } catch (error) {
      if (mountedRef.current && workspaceEpochRef.current === epoch) {
        setExportError(
          error instanceof Error ? error.message : 'Photo export failed.',
        );
      }
    } finally {
      exportingRef.current = false;
      if (mountedRef.current) {
        setIsExporting(false);
      }
    }
  }, [selectedId, exportFormat, iconSettings, logoSettings]);

  const dismissMediaError = useCallback(() => setMediaError(null), []);
  const dismissAssetError = useCallback(() => setAssetError(null), []);
  const dismissExportError = useCallback(() => setExportError(null), []);
  const dismissVideoExportNotice = useCallback(() => setVideoExportNotice(null), []);

  const exportVideo = useCallback(async () => {
    const current = itemsRef.current.find((item) => item.id === selectedId);
    if (!current || current.kind !== 'video' || exportingRef.current || isReauthenticating) return;

    const currentSubtitleState =
      subtitleStatesRef.current[current.id] ?? EMPTY_SUBTITLE_STATE;

    // Freeze immutable snapshot at export start so later selection, styling, or cue edits cannot alter output.
    const snapshot: VideoExportSnapshot = {
      mediaId: current.id,
      sourceUrl: current.url,
      sourceName: current.file.name,
      width: current.width,
      height: current.height,
      durationSec: current.duration,
      icon: iconRef.current,
      iconSettings: { ...iconSettings },
      logo: logoRef.current,
      logoSettings: { ...logoSettings },
      cues: currentSubtitleState.cues.map((cue) => ({ ...cue })),
      subtitleStyle: { ...currentSubtitleState.style },
      subtitleEnabled: currentSubtitleState.enabled,
      format: videoFormat,
      bitrateMbps: videoBitrateMbps,
    };

    const jobId = ++jobSeqRef.current;
    const workspaceEpoch = workspaceEpochRef.current;
    const controller = new AbortController();
    const job: ActiveVideoExportJob = {
      jobId,
      workspaceEpoch,
      mediaId: current.id,
      controller,
      cancelled: false,
    };

    activeJobRef.current = job;
    exportingRef.current = true;
    setIsExporting(true);
    setExportError(null);
    setVideoExportNotice(null);
    setVideoExportStage('preparing');
    setVideoExportProgress(0);

    try {
      const result = await exportBrandedVideo(snapshot, {
        signal: controller.signal,
        onStageChange: (stage) => {
          if (
            mountedRef.current &&
            !job.cancelled &&
            activeJobRef.current?.jobId === jobId
          ) {
            setVideoExportStage(stage);
          }
        },
        onProgress: (ratio) => {
          if (
            mountedRef.current &&
            !job.cancelled &&
            activeJobRef.current?.jobId === jobId
          ) {
            setVideoExportProgress(ratio);
          }
        },
      });
      if (
        !mountedRef.current ||
        job.cancelled ||
        activeJobRef.current?.jobId !== jobId ||
        workspaceEpochRef.current !== workspaceEpoch
      ) {
        return;
      }
      triggerBlobDownload(result.blob, result.filename);
      setVideoExportNotice(
        `Download started: ${result.filename} (${result.actualMime}).`,
      );
    } catch (error) {
      if (
        error instanceof ExportCancelledError ||
        job.cancelled ||
        controller.signal.aborted
      ) {
        return;
      }
      if (
        mountedRef.current &&
        activeJobRef.current?.jobId === jobId &&
        workspaceEpochRef.current === workspaceEpoch
      ) {
        setExportError(
          error instanceof Error ? error.message : 'Video export failed.',
        );
      }
    } finally {
      if (activeJobRef.current?.jobId === jobId) {
        activeJobRef.current = null;
        exportingRef.current = false;
        if (mountedRef.current) {
          setIsExporting(false);
          setVideoExportStage('idle');
          setVideoExportProgress(0);
        }
      } else if (!activeJobRef.current && exportingRef.current) {
        exportingRef.current = false;
      }
    }
  }, [selectedId, iconSettings, logoSettings, videoFormat, videoBitrateMbps, isReauthenticating]);

  const cancelVideoExport = useCallback(() => {
    invalidateActiveExport(
      'Video export cancelled. Applied cues are intact and you can retry.',
    );
  }, [invalidateActiveExport]);

  const updateVideoSubtitleState = useCallback(
    (videoId: string, updater: (prev: VideoSubtitleState) => VideoSubtitleState) => {
      setSubtitleStates((prev) => {
        const current = prev[videoId] ?? EMPTY_SUBTITLE_STATE;
        const nextState = updater(current);
        const nextMap = { ...prev, [videoId]: nextState };
        subtitleStatesRef.current = nextMap;
        return nextMap;
      });
    },
    [],
  );

  const importSrtFile = useCallback(
    async (videoId: string, file: File) => {
      const targetItem = itemsRef.current.find((item) => item.id === videoId);
      if (!targetItem || targetItem.kind !== 'video') return;

      const reqId = (srtReqMapRef.current[videoId] ?? 0) + 1;
      srtReqMapRef.current[videoId] = reqId;

      try {
        const durationMs = Math.floor(targetItem.duration * 1000);
        const { segments: cues, errors, overlaps } = await ManualSrtProvider.getSubtitles({
          file,
          durationMs,
        });
        if (!mountedRef.current || reqId !== srtReqMapRef.current[videoId]) return;
        if (!itemsRef.current.some((item) => item.id === videoId)) return;

        if (overlaps.length) {
          updateVideoSubtitleState(videoId, (prev) => ({
            ...prev,
            pendingImport: null,
            importErrors: errors,
            errorMessage: overlaps[0].message,
          }));
          return;
        }

        if (cues.length === 0) {
          updateVideoSubtitleState(videoId, (prev) => ({
            ...prev,
            importErrors: errors,
            pendingImport: null,
            errorMessage: `No valid subtitle cues found in "${file.name}". Fix the invalid block(s) and try again.`,
          }));
          return;
        }

        const currentSubState =
          subtitleStatesRef.current[videoId] ?? EMPTY_SUBTITLE_STATE;
        const hasPartialErrors = errors.length > 0;
        const requiresUnsavedConfirmation = currentSubState.hasUnsavedEdits;

        if (hasPartialErrors || requiresUnsavedConfirmation) {
          updateVideoSubtitleState(videoId, (prev) => ({
            ...prev,
            importErrors: [],
            errorMessage: null,
            pendingImport: {
              videoId,
              filename: file.name,
              cues,
              errors,
              warnings: overlaps,
              requiresUnsavedConfirmation,
              hasPartialErrors,
            },
          }));
          return;
        }

        updateVideoSubtitleState(videoId, (prev) => ({
          ...prev,
          cues,
          draftCues: cuesToDrafts(cues),
          draftErrors: {},
          enabled: true,
          hasUnsavedEdits: false,
          sourceFilename: file.name,
          warnings: overlaps,
          qualityWarnings: cues.flatMap((cue) => cue.validationWarnings),
          importErrors: [],
          pendingImport: null,
          errorMessage: null,
        }));
      } catch (error) {
        if (!mountedRef.current || reqId !== srtReqMapRef.current[videoId]) return;
        if (!itemsRef.current.some((item) => item.id === videoId)) return;
        updateVideoSubtitleState(videoId, (prev) => ({
          ...prev,
          pendingImport: null,
          importErrors: [],
          errorMessage:
            error instanceof Error
              ? error.message
              : `Could not read "${file.name}".`,
        }));
      }
    },
    [updateVideoSubtitleState],
  );

  const confirmSrtImport = useCallback(
    (videoId: string) => {
      updateVideoSubtitleState(videoId, (prev) => {
        if (!prev.pendingImport || prev.pendingImport.videoId !== videoId) {
          return prev;
        }
        if (prev.hasUnsavedEdits && !prev.pendingImport.requiresUnsavedConfirmation) {
          return {
            ...prev,
            pendingImport: {
              ...prev.pendingImport,
              requiresUnsavedConfirmation: true,
            },
          };
        }
        return {
          ...prev,
          cues: prev.pendingImport.cues,
          draftCues: cuesToDrafts(prev.pendingImport.cues),
          draftErrors: {},
          enabled: true,
          hasUnsavedEdits: false,
          sourceFilename: prev.pendingImport.filename,
          warnings: prev.pendingImport.warnings,
          qualityWarnings: prev.pendingImport.cues.flatMap((cue) => cue.validationWarnings),
          importErrors: [],
          pendingImport: null,
          errorMessage: null,
        };
      });
    },
    [updateVideoSubtitleState],
  );

  const cancelSrtImport = useCallback(
    (videoId: string) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        pendingImport: null,
        importErrors: [],
        errorMessage: null,
      }));
    },
    [updateVideoSubtitleState],
  );

  const downloadSrt = useCallback((videoId: string) => {
    const item = itemsRef.current.find((entry) => entry.id === videoId);
    if (!item || item.kind !== 'video') return;

    const subState = subtitleStatesRef.current[videoId] ?? EMPTY_SUBTITLE_STATE;
    if (subState.cues.length === 0) return;

    const srtContent = serializeSrt(subState.cues);
    const blob = new Blob([srtContent], {
      type: 'application/x-subrip;charset=utf-8',
    });
    const filename = `${sanitizeBaseFilename(item.file.name)}.srt`;
    triggerBlobDownload(blob, filename);
  }, []);

  const dismissSubtitleError = useCallback(
    (videoId: string) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        importErrors: [],
        errorMessage: null,
      }));
    },
    [updateVideoSubtitleState],
  );

  const getVideoDurationMs = useCallback((videoId: string): number | undefined => {
    const item = itemsRef.current.find((entry) => entry.id === videoId);
    if (!item || item.kind !== 'video') return undefined;
    return Number.isFinite(item.duration) && item.duration > 0
      ? Math.floor(item.duration * 1000)
      : undefined;
  }, []);

  const applyExperimentalCues = useCallback((videoId: string, generated: ExperimentalSubtitleCue[]) => {
    const durationMs = getVideoDurationMs(videoId);
    if (!durationMs || !generated.length) return false;
    const ids = new Set(generated.map((cue) => cue.id));
    if (ids.size !== generated.length || generated.some((cue, index) =>
      !cue.id || !cue.en.trim() || !cue.tr.trim() ||
      cue.en.replace(/\r\n?/g, '\n').trim().split('\n').some((line) => !line.trim()) ||
      !Number.isSafeInteger(cue.start_ms) || !Number.isSafeInteger(cue.end_ms) ||
      cue.start_ms < (generated[index - 1]?.end_ms ?? 0) ||
      cue.end_ms <= cue.start_ms || cue.end_ms > durationMs)) return false;
    const cues = toSubtitleSegments(generated.map((cue) => ({
      id: cue.id, startMs: cue.start_ms, endMs: cue.end_ms, text: cue.en.replace(/\r\n?/g, '\n').trim(),
    }))).map((cue, index) => ({
      ...cue,
      sourceText: generated[index].tr,
      sourceLanguage: 'tr',
      provider: { id: 'local-ai' as const },
      reviewStatus: 'reviewed' as const,
    }));
    updateVideoSubtitleState(videoId, (prev) => ({
      ...prev, cues, draftCues: cuesToDrafts(cues), draftErrors: {},
      enabled: true, sourceFilename: 'Reviewed automatic subtitles',
      hasUnsavedEdits: false, warnings: [], pendingImport: null,
      importErrors: [], errorMessage: null,
      qualityWarnings: cues.flatMap((cue) => cue.validationWarnings),
    }));
    return true;
  }, [getVideoDurationMs, updateVideoSubtitleState]);

  const toggleSubtitlesEnabled = useCallback(
    (videoId: string, enabled: boolean) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        enabled,
      }));
    },
    [updateVideoSubtitleState],
  );

  const updateSubtitleStyle = useCallback(
    (videoId: string, patch: Partial<SubtitleStyle>) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        style: { ...prev.style, ...patch },
      }));
    },
    [updateVideoSubtitleState],
  );

  const resetSubtitleStyle = useCallback(
    (videoId: string) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        style: DEFAULT_SUBTITLE_STYLE,
      }));
    },
    [updateVideoSubtitleState],
  );

  const addCueDraft = useCallback(
    (videoId: string) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const nextDrafts = [
          ...prev.draftCues,
          createNewCueDraft(prev.draftCues, durationMs),
        ];
        const validation = validateCueDrafts(nextDrafts, { durationMs });
        return {
          ...prev,
          draftCues: nextDrafts,
          draftErrors: validation.errors,
          hasUnsavedEdits: true,
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const updateCueDraft = useCallback(
    (
      videoId: string,
      cueId: string,
      patch: Partial<Pick<CueDraft, 'startText' | 'endText' | 'text'>>,
    ) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const nextDrafts = prev.draftCues.map((draft) =>
          draft.id === cueId ? { ...draft, ...patch } : draft,
        );
        const validation = validateCueDrafts(nextDrafts, { durationMs });
        return {
          ...prev,
          draftCues: nextDrafts,
          draftErrors: validation.errors,
          hasUnsavedEdits: true,
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const deleteCueDraft = useCallback(
    (videoId: string, cueId: string) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const nextDrafts = prev.draftCues.filter((draft) => draft.id !== cueId);
        const validation = validateCueDrafts(nextDrafts, { durationMs });
        return {
          ...prev,
          draftCues: nextDrafts,
          draftErrors: validation.errors,
          hasUnsavedEdits: true,
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const splitCueDraft = useCallback(
    (videoId: string, cueId: string) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const { drafts: nextDrafts, newCueId } = splitCueAtMidpoint(
          prev.draftCues,
          cueId,
        );
        if (!newCueId) return prev;
        const validation = validateCueDrafts(nextDrafts, { durationMs });
        return {
          ...prev,
          draftCues: nextDrafts,
          draftErrors: validation.errors,
          hasUnsavedEdits: true,
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const mergeCueDraftNext = useCallback(
    (videoId: string, cueId: string) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const { drafts: nextDrafts, mergedCueId } = mergeAdjacentCues(
          prev.draftCues,
          cueId,
        );
        if (!mergedCueId) return prev;
        const validation = validateCueDrafts(nextDrafts, { durationMs });
        return {
          ...prev,
          draftCues: nextDrafts,
          draftErrors: validation.errors,
          hasUnsavedEdits: true,
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const applyCueEdits = useCallback(
    (videoId: string) => {
      const durationMs = getVideoDurationMs(videoId);
      updateVideoSubtitleState(videoId, (prev) => {
        const validation = validateCueDrafts(prev.draftCues, { durationMs });
        if (!validation.isValid) {
          return {
            ...prev,
            draftErrors: validation.errors,
          };
        }
        const cues = toSubtitleSegments(validation.cues, { previous: prev.cues });
        return {
          ...prev,
          cues,
          draftCues: cuesToDrafts(cues),
          draftErrors: {},
          hasUnsavedEdits: false,
          warnings: [],
          qualityWarnings: cues.flatMap((cue) => cue.validationWarnings),
        };
      });
    },
    [getVideoDurationMs, updateVideoSubtitleState],
  );

  const discardCueEdits = useCallback(
    (videoId: string) => {
      updateVideoSubtitleState(videoId, (prev) => ({
        ...prev,
        draftCues: cuesToDrafts(prev.cues),
        draftErrors: {},
        hasUnsavedEdits: false,
      }));
    },
    [updateVideoSubtitleState],
  );

  const seekToCue = useCallback((videoId: string, timeMs: number) => {
    setSeekRequest({
      id: ++seekSeqRef.current,
      videoId,
      timeMs: Math.max(0, timeMs),
    });
  }, []);

  return {
    items,
    selectedId,
    selectedItem,
    selectedSubtitleState,
    selectedSubtitleWarnings,
    subtitleStates,
    seekRequest,
    logo,
    icon,
    logoSettings,
    iconSettings,
    exportFormat,
    videoFormat,
    videoBitrateMbps,
    videoExportStage,
    videoExportProgress,
    videoExportNotice,
    mediaError,
    assetError,
    exportError,
    isAddingMedia,
    isExporting,
    isDirty,
    addFiles,
    selectItem,
    removeItem,
    clearAll,
    uploadLogo,
    removeLogo,
    uploadIcon,
    removeIcon,
    updateLogoSettings,
    updateIconSettings,
    setExportFormat,
    exportPhoto,
    setVideoFormat,
    setVideoBitrateMbps,
    exportVideo,
    cancelVideoExport,
    importSrtFile,
    confirmSrtImport,
    cancelSrtImport,
    downloadSrt,
    applyExperimentalCues,
    dismissSubtitleError,
    toggleSubtitlesEnabled,
    updateSubtitleStyle,
    resetSubtitleStyle,
    addCueDraft,
    updateCueDraft,
    deleteCueDraft,
    splitCueDraft,
    mergeCueDraftNext,
    applyCueEdits,
    discardCueEdits,
    seekToCue,
    dismissMediaError,
    dismissAssetError,
    dismissExportError,
    dismissVideoExportNotice,
  };
}
