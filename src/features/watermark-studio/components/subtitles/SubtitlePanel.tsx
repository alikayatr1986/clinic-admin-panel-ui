import { useId, useRef } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { SubtitlePanelProps } from '../../types/watermark-studio.types';
import { DEFAULT_SUBTITLE_STYLE } from '../../utils/compositor.utils';
import { cuesToDrafts } from '../../utils/srt.utils';
import { CueEditorList } from './CueEditorList';
import { SubtitleStyleControls } from './SubtitleStyleControls';

const NOOP = () => {};

export function SubtitlePanel({
  videoItem,
  subtitleState,
  qualityWarnings,
  onImportSrt,
  onConfirmImport,
  onCancelImport,
  onDownloadSrt,
  onDismissError,
  onToggleEnabled = NOOP,
  onUpdateStyle = NOOP,
  onResetStyle = NOOP,
  onAddCue = NOOP,
  onUpdateCueDraft = NOOP,
  onDeleteCue = NOOP,
  onSplitCue = NOOP,
  onMergeCueNext = NOOP,
  onApplyCueEdits = NOOP,
  onDiscardCueEdits = NOOP,
  onSeekToCue = NOOP,
}: SubtitlePanelProps) {
  const srtInputId = useId();
  const enabledToggleId = useId();
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  const {
    cues,
    draftCues,
    draftErrors,
    style,
    enabled,
    hasUnsavedEdits,
    sourceFilename,
    warnings,
    importErrors,
    pendingImport,
    errorMessage,
  } = subtitleState;

  const resolvedDraftCues = draftCues ?? cuesToDrafts(cues);
  const resolvedDraftErrors = draftErrors ?? {};
  const resolvedStyle = style ?? DEFAULT_SUBTITLE_STYLE;
  const fallbackOverlapWarnings = warnings.map((warning) => ({
    id: `overlap-${warning.previousCueNumber}-${warning.currentCueNumber}`,
    kind: 'overlap' as const,
    cueNumber: warning.currentCueNumber,
    message: warning.message,
  }));
  const resolvedWarnings =
    qualityWarnings !== undefined
      ? qualityWarnings
      : subtitleState.qualityWarnings && subtitleState.qualityWarnings.length > 0
        ? subtitleState.qualityWarnings
        : fallbackOverlapWarnings;
  const onlyOverlaps =
    resolvedWarnings.length > 0 &&
    resolvedWarnings.every((warning) => warning.kind === 'overlap');

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <CardTitle asChild>
              <h2>Subtitles (SRT)</h2>
            </CardTitle>
            <p className="truncate text-xs text-muted-foreground">
              For {videoItem.file.name}
              {sourceFilename ? ` · Loaded: ${sourceFilename}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="pr-2">
              <Checkbox
                id={enabledToggleId}
                label="Show subtitles"
                checked={enabled}
                onChange={(event) => onToggleEnabled(event.target.checked)}
              />
            </div>
            <Badge variant="secondary">
              {cues.length} {cues.length === 1 ? 'cue' : 'cues'}
            </Badge>
            <input
              id={srtInputId}
              ref={srtInputRef}
              type="file"
              accept=".srt,text/plain,application/x-subrip"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void onImportSrt(file);
                }
                event.target.value = '';
              }}
              className="sr-only"
            />
            <Label htmlFor={srtInputId} className="sr-only">
              Import SRT file
            </Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => srtInputRef.current?.click()}
            >
              <Upload aria-hidden="true" className="size-3.5" />
              Import SRT
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={cues.length === 0}
              onClick={onDownloadSrt}
            >
              <Download aria-hidden="true" className="size-3.5" />
              Download SRT
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMessage && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{errorMessage}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Dismiss subtitle error"
                onClick={onDismissError}
              >
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
            {importErrors.length > 0 && (
              <ul className="list-disc space-y-1 pl-4">
                {importErrors.map((err) => (
                  <li key={`${err.blockNumber}-${err.startLine}`}>
                    Block {err.blockNumber} (line {err.startLine}
                    {err.cueNumber ? `, cue ${err.cueNumber}` : ''}): {err.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {pendingImport && (
          <div
            role="region"
            aria-label="Confirm SRT import"
            className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950"
          >
            <div className="space-y-1">
              <p className="break-all font-semibold">
                Review import from {pendingImport.filename}
              </p>
              <p>
                Found {pendingImport.cues.length} valid{' '}
                {pendingImport.cues.length === 1 ? 'cue' : 'cues'}
                {pendingImport.hasPartialErrors
                  ? ` and ${pendingImport.errors.length} invalid ${pendingImport.errors.length === 1 ? 'block' : 'blocks'}.`
                  : '.'}
              </p>
              {pendingImport.requiresUnsavedConfirmation && (
                <p className="font-medium">
                  This video has unsaved subtitle edits. Confirming will replace the current cues.
                </p>
              )}
            </div>

            {pendingImport.errors.length > 0 && (
              <ul className="list-disc space-y-1 pl-4 text-amber-900">
                {pendingImport.errors.map((err) => (
                  <li key={`${err.blockNumber}-${err.startLine}`}>
                    Block {err.blockNumber} (line {err.startLine}
                    {err.cueNumber ? `, cue ${err.cueNumber}` : ''}): {err.reason}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" onClick={onConfirmImport}>
                {pendingImport.hasPartialErrors
                  ? 'Import valid cues only'
                  : 'Replace existing cues'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCancelImport}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {resolvedWarnings.length > 0 && (
          <div
            role="status"
            aria-label="Subtitle review warnings"
            className="space-y-1 rounded-lg border border-amber-300 bg-amber-50/60 p-3 text-xs text-amber-950"
          >
            <p className="font-medium">
              {onlyOverlaps
                ? `Overlap warnings (${resolvedWarnings.length}) — timings kept as imported:`
                : `Subtitle warnings (${resolvedWarnings.length}) — review before export:`}
            </p>
            <ul className="list-disc space-y-1 pl-4">
              {resolvedWarnings.map((warning) => (
                <li key={warning.id}>{warning.message}</li>
              ))}
            </ul>
          </div>
        )}

        <SubtitleStyleControls
          style={resolvedStyle}
          onUpdateStyle={onUpdateStyle}
          onResetStyle={onResetStyle}
        />

        <CueEditorList
          appliedCues={subtitleState.cues}
          draftCues={resolvedDraftCues}
          draftErrors={resolvedDraftErrors}
          hasUnsavedEdits={hasUnsavedEdits}
          onAddCue={onAddCue}
          onUpdateCueDraft={onUpdateCueDraft}
          onDeleteCue={onDeleteCue}
          onSplitCue={onSplitCue}
          onMergeCueNext={onMergeCueNext}
          onApplyCueEdits={onApplyCueEdits}
          onDiscardCueEdits={onDiscardCueEdits}
          onSeekToCue={onSeekToCue}
        />
      </CardContent>
    </Card>
  );
}
