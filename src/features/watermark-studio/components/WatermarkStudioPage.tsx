import { useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWatermarkStudio } from '../hooks/useWatermarkStudio';
import type { WatermarkStudioPageProps } from '../types/watermark-studio.types';
import { BrandingControlsPanel } from './branding/BrandingControlsPanel';
import { MediaLibraryPanel } from './media-library/MediaLibraryPanel';
import { PreviewStage } from './preview/PreviewStage';
import { ExperimentalSubtitlePanel } from './subtitles/ExperimentalSubtitlePanel';
import { SubtitlePanel } from './subtitles/SubtitlePanel';

export function WatermarkStudioPage({
  registerBlocker,
  isReauthenticating = false,
}: WatermarkStudioPageProps) {
  const studio = useWatermarkStudio(registerBlocker, isReauthenticating);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const canExportPhoto = studio.selectedItem?.kind === 'image';
  const isVideoSelected = studio.selectedItem?.kind === 'video';

  return (
    <section aria-label="Watermark Studio workspace" className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-slate-50/70 px-4 py-3 text-xs text-slate-700">
        <div className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-primary" />
          <p>
            Keep this signed-in tab open for offline SRT work. Opening or reloading Studio requires a live admin session.
          </p>
        </div>
        <Badge variant="secondary">On-device · No server uploads</Badge>
      </div>

      {previewError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          <span>{previewError}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Dismiss preview error"
            onClick={() => setPreviewError(null)}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[290px_minmax(0,1fr)_310px]">
        <MediaLibraryPanel
          items={studio.items}
          selectedId={studio.selectedId}
          errorMessage={studio.mediaError}
          isBusy={studio.isAddingMedia || studio.isExporting}
          onAddFiles={studio.addFiles}
          onSelectItem={(id) => {
            setPreviewError(null);
            studio.selectItem(id);
          }}
          onRemoveItem={(id) => {
            setPreviewError(null);
            studio.removeItem(id);
          }}
          onClearAll={() => {
            setPreviewError(null);
            studio.clearAll();
          }}
          onDismissError={studio.dismissMediaError}
        />

        <PreviewStage
          selectedItem={studio.selectedItem}
          logo={studio.logo}
          icon={studio.icon}
          logoSettings={studio.logoSettings}
          iconSettings={studio.iconSettings}
          exportFormat={studio.exportFormat}
          subtitleState={isVideoSelected ? studio.selectedSubtitleState : undefined}
          seekRequest={studio.seekRequest}
          onPreviewError={setPreviewError}
        />

        <BrandingControlsPanel
          logo={studio.logo}
          icon={studio.icon}
          logoSettings={studio.logoSettings}
          iconSettings={studio.iconSettings}
          assetError={studio.assetError}
          exportFormat={studio.exportFormat}
          canExportPhoto={Boolean(canExportPhoto)}
          isVideoSelected={Boolean(isVideoSelected)}
          selectedItemName={studio.selectedItem?.file.name ?? null}
          isExporting={studio.isExporting}
          exportError={studio.exportError}
          videoFormat={studio.videoFormat}
          videoBitrateMbps={studio.videoBitrateMbps}
          subtitleBurnInEnabled={studio.selectedSubtitleState.enabled}
          appliedCueCount={studio.selectedSubtitleState.cues.length}
          hasUnsavedCueEdits={studio.selectedSubtitleState.hasUnsavedEdits}
          videoExportStage={studio.videoExportStage}
          videoExportProgress={studio.videoExportProgress}
          videoExportNotice={studio.videoExportNotice}
          onUploadLogo={(file) => {
            setPreviewError(null);
            return studio.uploadLogo(file);
          }}
          onRemoveLogo={() => {
            setPreviewError(null);
            studio.removeLogo();
          }}
          onUploadIcon={(file) => {
            setPreviewError(null);
            return studio.uploadIcon(file);
          }}
          onRemoveIcon={() => {
            setPreviewError(null);
            studio.removeIcon();
          }}
          onUpdateLogoSettings={(patch) => {
            setPreviewError(null);
            studio.updateLogoSettings(patch);
          }}
          onUpdateIconSettings={(patch) => {
            setPreviewError(null);
            studio.updateIconSettings(patch);
          }}
          onChangeExportFormat={(format) => {
            setPreviewError(null);
            studio.setExportFormat(format);
          }}
          onExportPhoto={studio.exportPhoto}
          onChangeVideoFormat={studio.setVideoFormat}
          onChangeVideoBitrate={studio.setVideoBitrateMbps}
          onExportVideo={studio.exportVideo}
          onCancelVideoExport={studio.cancelVideoExport}
          onDismissAssetError={studio.dismissAssetError}
          onDismissExportError={studio.dismissExportError}
          onDismissVideoExportNotice={studio.dismissVideoExportNotice}
        />
      </div>

      {import.meta.env.DEV && import.meta.env.VITE_WATERMARK_EXPERIMENT === '1' &&
        studio.selectedItem?.kind === 'video' && (
          <ExperimentalSubtitlePanel
            key={studio.selectedItem.id}
            file={studio.selectedItem.file}
            isReauthenticating={isReauthenticating}
            onSeek={(timeMs) => studio.seekToCue(studio.selectedItem!.id, timeMs)}
            onApply={(cues) => studio.applyExperimentalCues(studio.selectedItem!.id, cues)}
          />
        )}

      {isVideoSelected && studio.selectedItem && (
        <SubtitlePanel
          videoItem={studio.selectedItem}
          subtitleState={studio.selectedSubtitleState}
          qualityWarnings={studio.selectedSubtitleWarnings}
          onImportSrt={(file) => studio.importSrtFile(studio.selectedItem!.id, file)}
          onConfirmImport={() => studio.confirmSrtImport(studio.selectedItem!.id)}
          onCancelImport={() => studio.cancelSrtImport(studio.selectedItem!.id)}
          onDownloadSrt={() => studio.downloadSrt(studio.selectedItem!.id)}
          onDismissError={() => studio.dismissSubtitleError(studio.selectedItem!.id)}
          onToggleEnabled={(enabled) =>
            studio.toggleSubtitlesEnabled(studio.selectedItem!.id, enabled)
          }
          onUpdateStyle={(patch) =>
            studio.updateSubtitleStyle(studio.selectedItem!.id, patch)
          }
          onResetStyle={() => studio.resetSubtitleStyle(studio.selectedItem!.id)}
          onAddCue={() => studio.addCueDraft(studio.selectedItem!.id)}
          onUpdateCueDraft={(cueId, patch) =>
            studio.updateCueDraft(studio.selectedItem!.id, cueId, patch)
          }
          onDeleteCue={(cueId) =>
            studio.deleteCueDraft(studio.selectedItem!.id, cueId)
          }
          onSplitCue={(cueId) =>
            studio.splitCueDraft(studio.selectedItem!.id, cueId)
          }
          onMergeCueNext={(cueId) =>
            studio.mergeCueDraftNext(studio.selectedItem!.id, cueId)
          }
          onApplyCueEdits={() => studio.applyCueEdits(studio.selectedItem!.id)}
          onDiscardCueEdits={() => studio.discardCueEdits(studio.selectedItem!.id)}
          onSeekToCue={(timeMs) =>
            studio.seekToCue(studio.selectedItem!.id, timeMs)
          }
        />
      )}

      <p className="text-center text-xs text-muted-foreground">
        Video preview and export run in your browser.
      </p>
    </section>
  );
}
