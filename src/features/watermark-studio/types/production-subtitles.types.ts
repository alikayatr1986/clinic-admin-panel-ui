import type { ExperimentalSubtitleCue, LocalRecognitionPanelProps, MediaItem, StudioAIProvider, SubtitleCue } from './watermark-studio.types';

export interface StudioTranslationRequest {
  provider: StudioAIProvider;
  source: readonly SubtitleCue[];
  clipDurationMs: number;
  confirmedAt: string;
  signal: AbortSignal;
}

export type StudioTranscriptionProvider = StudioAIProvider;

export interface StudioTranscriptionRequest {
  provider: StudioTranscriptionProvider;
  video: MediaItem;
  confirmedAt: string;
  signal: AbortSignal;
}

export interface StudioCueTranslation {
  id: string;
  translation: string;
}

export interface ProductionSubtitleVideoProps extends LocalRecognitionPanelProps {
  recognitionEnabled?: boolean;
  transcriptionEnabled?: boolean;
  onApply: (cues: ExperimentalSubtitleCue[]) => boolean | undefined;
}

export interface ProductionSubtitleDraft {
  source: SubtitleCue[] | null;
  review: ExperimentalSubtitleCue[];
}

export interface ProductionSubtitleCatalogProps {
  items?: readonly MediaItem[];
  onExpired?: () => void;
  workflow?: ProductionSubtitleVideoProps;
  suspended?: boolean;
  unavailableReason?: string;
}

export interface ProductionSubtitleWorkflowProps extends ProductionSubtitleVideoProps {
  providers: StudioAIProvider[];
  transcriptionProviders: StudioTranscriptionProvider[];
  checkingProviders: boolean;
  checkingTranscriptionProviders: boolean;
  suspended: boolean;
  refreshProviders: () => void;
  onExpired?: () => void;
  draft: ProductionSubtitleDraft;
  updateDraft: (update: (draft: ProductionSubtitleDraft) => ProductionSubtitleDraft) => void;
}

export interface StudioTranscriptionConsentProps {
  destination: StudioTranscriptionProvider;
  confirmingDisabled: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export interface StudioTranslationConsentProps {
  destination: StudioAIProvider;
  cueCount: number;
  confirmingDisabled: boolean;
  retry: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onRestoreFocus: () => void;
}

export interface PendingStudioTranslation {
  source: readonly SubtitleCue[];
  providerKey: string;
  retry: boolean;
}
