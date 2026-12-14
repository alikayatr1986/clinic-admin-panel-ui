export type WatermarkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export type IconWatermarkMode = 'single' | 'pattern';

export type PhotoExportFormat = 'png' | 'jpeg' | 'webp';

export type VideoExportFormat = 'auto' | 'mp4' | 'webm';

export type VideoExportBitrateMbps = 4 | 8 | 16;

export type VideoExportStage = 'idle' | 'preparing' | 'recording' | 'finalizing';

export interface VideoExportSnapshot {
  mediaId: string;
  sourceUrl: string;
  sourceName: string;
  width: number;
  height: number;
  durationSec: number;
  icon: BrandAsset | null;
  iconSettings: IconSettings;
  logo: BrandAsset | null;
  logoSettings: LogoSettings;
  cues: SubtitleCue[];
  subtitleStyle: SubtitleStyle;
  subtitleEnabled: boolean;
  format: VideoExportFormat;
  bitrateMbps: VideoExportBitrateMbps;
}

export interface VideoExportResult {
  blob: Blob;
  filename: string;
  actualMime: string;
  ext: 'mp4' | 'webm';
  requestedFormat: VideoExportFormat;
}

export interface VideoExportCapabilities {
  hasMediaRecorder: boolean;
  hasCaptureStream: boolean;
  mp4Supported: boolean;
  webmSupported: boolean;
}

export type MediaKind = 'image' | 'video';

export interface MediaItem {
  id: string;
  file: File;
  url: string;
  kind: MediaKind;
  element: HTMLImageElement | HTMLVideoElement;
  width: number;
  height: number;
  duration: number;
}

export interface BrandAsset {
  file: File;
  url: string;
  element: HTMLImageElement;
  width: number;
  height: number;
}

export interface LogoSettings {
  enabled: boolean;
  size: number;
  opacity: number;
  position: WatermarkPosition;
}

export interface IconSettings {
  enabled: boolean;
  size: number;
  opacity: number;
  position: WatermarkPosition;
  mode: IconWatermarkMode;
}

export interface MediaLoadResult {
  added: MediaItem[];
  rejectedNames: string[];
}

export interface StampMetrics {
  width: number;
  height: number;
}

export interface OutputFormatConfig {
  ext: 'png' | 'jpg' | 'webp';
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  quality: number;
}

export interface WatermarkStudioPageProps {
  productionAIEnabled?: boolean;
  productionTranslationEnabled?: boolean;
  productionTranscriptionEnabled?: boolean;
  onExpired?: () => void;
  registerBlocker?: (blocker: (() => boolean) | null) => void;
  isReauthenticating?: boolean;
}

export interface ActiveVideoExportJob {
  jobId: number;
  workspaceEpoch: number;
  mediaId: string;
  controller: AbortController;
  cancelled: boolean;
}

export interface MediaLibraryPanelProps {
  items: MediaItem[];
  selectedId: string | null;
  errorMessage: string | null;
  isBusy: boolean;
  onAddFiles: (files: FileList | File[]) => void | Promise<void>;
  onSelectItem: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  onDismissError: () => void;
}

export interface PreviewStageProps {
  selectedItem: MediaItem | null;
  logo: BrandAsset | null;
  icon: BrandAsset | null;
  logoSettings: LogoSettings;
  iconSettings: IconSettings;
  exportFormat: PhotoExportFormat;
  subtitleState?: VideoSubtitleState;
  seekRequest?: SeekRequest | null;
  onPreviewError?: (message: string) => void;
}

export interface BrandingControlsPanelProps {
  logo: BrandAsset | null;
  icon: BrandAsset | null;
  logoSettings: LogoSettings;
  iconSettings: IconSettings;
  assetError: string | null;
  exportFormat: PhotoExportFormat;
  canExportPhoto: boolean;
  isVideoSelected: boolean;
  selectedItemName: string | null;
  isExporting: boolean;
  exportError: string | null;
  videoFormat: VideoExportFormat;
  videoBitrateMbps: VideoExportBitrateMbps;
  subtitleBurnInEnabled: boolean;
  appliedCueCount: number;
  hasUnsavedCueEdits: boolean;
  videoExportStage: VideoExportStage;
  videoExportProgress: number;
  videoExportNotice: string | null;
  onUploadLogo: (file: File) => void | Promise<void>;
  onRemoveLogo: () => void;
  onUploadIcon: (file: File) => void | Promise<void>;
  onRemoveIcon: () => void;
  onUpdateLogoSettings: (patch: Partial<LogoSettings>) => void;
  onUpdateIconSettings: (patch: Partial<IconSettings>) => void;
  onChangeExportFormat: (format: PhotoExportFormat) => void;
  onExportPhoto: () => void | Promise<void>;
  onChangeVideoFormat: (format: VideoExportFormat) => void;
  onChangeVideoBitrate: (bitrate: VideoExportBitrateMbps) => void;
  onExportVideo: () => void | Promise<void>;
  onCancelVideoExport: () => void;
  onDismissAssetError: () => void;
  onDismissExportError: () => void;
  onDismissVideoExportNotice: () => void;
}

export type SubtitlePosition = 'top' | 'center' | 'bottom';

export type SubtitleFontFamily = 'sans' | 'serif' | 'mono' | 'arabic';

export interface SubtitleStyle {
  fontFamily: SubtitleFontFamily;
  fontSizePercent: number;
  color: string;
  bold: boolean;
  backgroundOpacity: number;
  outline: boolean;
  position: SubtitlePosition;
  marginPercent: number;
}

export interface SubtitleCue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
}

export type SubtitleProviderId = 'manual-srt' | 'local-ai' | 'cloud-ai';

export interface SubtitleProviderMetadata {
  id: SubtitleProviderId;
  filename?: string;
}

export interface SubtitleSegment extends SubtitleCue {
  sourceText: string | null;
  sourceLanguage: string | null;
  targetLanguage: 'en';
  provider: SubtitleProviderMetadata;
  validationWarnings: SubtitleWarning[];
  reviewStatus: 'needs-review' | 'reviewed';
}

export interface SubtitleProviderResult {
  segments: SubtitleSegment[];
  errors: SrtBlockError[];
  overlaps: SubtitleOverlapWarning[];
}

export interface SubtitleProviderInput {
  file: File;
  durationMs?: number;
  signal?: AbortSignal;
}

export interface SubtitleProvider<Id extends SubtitleProviderId = SubtitleProviderId> {
  id: Id;
  available: boolean;
  getSubtitles(input: SubtitleProviderInput): Promise<SubtitleProviderResult>;
}

export type CloudAiProvider = SubtitleProvider<'cloud-ai'>;

export interface CueDraft {
  id: string;
  startText: string;
  endText: string;
  text: string;
}

export interface CueDraftFieldErrors {
  startText?: string;
  endText?: string;
  text?: string;
}

export type SubtitleWarningKind =
  | 'overlap'
  | 'reading-speed'
  | 'long-line'
  | 'line-count'
  | 'overflow'
  | 'watermark-collision';

export interface SubtitleWarning {
  id: string;
  kind: SubtitleWarningKind;
  cueNumber: number;
  cueId?: string;
  message: string;
}

export interface SeekRequest {
  id: number;
  videoId: string;
  timeMs: number;
}

export interface BrandOverlayRect {
  source: 'logo' | 'icon';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SubtitleLayoutBlock {
  cue: SubtitleCue;
  lines: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  overflowsWidth: boolean;
  overflowsHeight: boolean;
}

export interface SubtitleLayoutResult {
  font: string;
  fontSize: number;
  lineHeight: number;
  margin: number;
  maxTextWidth: number;
  blocks: SubtitleLayoutBlock[];
}

export interface DrawCompositeSubtitlesParams {
  cues: SubtitleCue[];
  style: SubtitleStyle;
  enabled: boolean;
  timeMs: number;
}

export interface DrawCompositeParams {
  item: MediaItem;
  width: number;
  height: number;
  icon: BrandAsset | null;
  iconSettings: IconSettings;
  logo: BrandAsset | null;
  logoSettings: LogoSettings;
  jpegBackground?: boolean;
  subtitles?: DrawCompositeSubtitlesParams;
}

export interface SrtBlockError {
  blockNumber: number;
  cueNumber: string | null;
  startLine: number;
  reason: string;
}

export interface SubtitleOverlapWarning {
  previousCueNumber: number;
  currentCueNumber: number;
  previousEndMs: number;
  currentStartMs: number;
  message: string;
}

export interface SrtParseResult {
  cues: SubtitleCue[];
  errors: SrtBlockError[];
  warnings: SubtitleOverlapWarning[];
}

export interface PendingSrtImport {
  videoId: string;
  filename: string;
  cues: SubtitleSegment[];
  errors: SrtBlockError[];
  warnings: SubtitleOverlapWarning[];
  requiresUnsavedConfirmation: boolean;
  hasPartialErrors: boolean;
}

export interface VideoSubtitleState {
  cues: SubtitleSegment[];
  draftCues: CueDraft[];
  draftErrors: Record<string, CueDraftFieldErrors>;
  style: SubtitleStyle;
  enabled: boolean;
  hasUnsavedEdits: boolean;
  sourceFilename: string | null;
  warnings: SubtitleOverlapWarning[];
  qualityWarnings: SubtitleWarning[];
  importErrors: SrtBlockError[];
  pendingImport: PendingSrtImport | null;
  errorMessage: string | null;
}

export type CueEditorPendingFocus =
  | { type: 'added'; prevLength: number }
  | { type: 'split'; index: number }
  | { type: 'merge'; cueId: string }
  | { type: 'delete'; index: number };

export interface CueEditorListProps {
  appliedCues?: SubtitleSegment[];
  draftCues: CueDraft[];
  draftErrors: Record<string, CueDraftFieldErrors>;
  hasUnsavedEdits: boolean;
  onAddCue: () => void;
  onUpdateCueDraft: (
    cueId: string,
    patch: Partial<Pick<CueDraft, 'startText' | 'endText' | 'text'>>,
  ) => void;
  onDeleteCue: (cueId: string) => void;
  onSplitCue: (cueId: string) => void;
  onMergeCueNext: (cueId: string) => void;
  onApplyCueEdits: () => void;
  onDiscardCueEdits: () => void;
  onSeekToCue: (timeMs: number) => void;
}

export interface SubtitleSelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SubtitleStyleControlsProps {
  style: SubtitleStyle;
  onUpdateStyle: (patch: Partial<SubtitleStyle>) => void;
  onResetStyle: () => void;
}

export interface SubtitlePanelProps {
  videoItem: MediaItem;
  subtitleState: VideoSubtitleState;
  qualityWarnings?: SubtitleWarning[];
  onImportSrt: (file: File) => void | Promise<void>;
  onConfirmImport: () => void;
  onCancelImport: () => void;
  onDownloadSrt: () => void;
  onDismissError: () => void;
  onToggleEnabled?: (enabled: boolean) => void;
  onUpdateStyle?: (patch: Partial<SubtitleStyle>) => void;
  onResetStyle?: () => void;
  onAddCue?: () => void;
  onUpdateCueDraft?: (
    cueId: string,
    patch: Partial<Pick<CueDraft, 'startText' | 'endText' | 'text'>>,
  ) => void;
  onDeleteCue?: (cueId: string) => void;
  onSplitCue?: (cueId: string) => void;
  onMergeCueNext?: (cueId: string) => void;
  onApplyCueEdits?: () => void;
  onDiscardCueEdits?: () => void;
  onSeekToCue?: (timeMs: number) => void;
}

export interface ExperimentalSubtitleCue {
  id: string;
  start_ms: number;
  end_ms: number;
  tr: string;
  en: string;
  timing_adjusted: boolean;
  timing_source?: 'whisper-window-offset' | 'activity-window-estimate';
  review_flags?: string[];
}

export interface StudioAIProvider {
  id: string;
  revision: number;
  name: string;
  protocol: string;
  base_url: string;
  model: string;
}

export type StudioTranslationConnection =
  | { provider: 'saved'; id: string; revision: number }
  | { provider: 'legacy'; model: string };

export interface ExperimentalSubtitlePanelProps {
  isReauthenticating?: boolean;
  file: File;
  onSeek: (timeMs: number) => void;
  onApply: (cues: ExperimentalSubtitleCue[]) => boolean;
}

export interface LocalRecognitionDraft {
  cues: SubtitleCue[] | null;
  setCues: (update: (current: SubtitleCue[] | null) => SubtitleCue[] | null) => void;
}

export interface LocalRecognitionControlsProps {
  showRecognition?: boolean;
  secondary?: boolean;
  job: {
    cues: SubtitleCue[] | null;
    running: boolean;
    message: string;
    ineligible: string | null;
    recognize: () => Promise<SubtitleCue[] | undefined>;
    cancel: () => void;
    editCue: (id: string, text: string) => void;
  };
  disabled?: boolean;
  onSeek: (timeMs: number) => void;
}

export interface LocalRecognitionPanelProps {
  video: MediaItem;
  onSeek: (timeMs: number) => void;
}
