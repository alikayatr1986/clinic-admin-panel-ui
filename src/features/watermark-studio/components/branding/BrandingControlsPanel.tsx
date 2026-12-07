import { useId, useRef } from 'react';
import { Download, Layers, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type {
  BrandingControlsPanelProps,
  VideoExportBitrateMbps,
  VideoExportFormat,
} from '../../types/watermark-studio.types';
import {
  WATERMARK_POSITIONS,
  formatPositionLabel,
} from '../../utils/compositor.utils';

export function BrandingControlsPanel({
  logo,
  icon,
  logoSettings,
  iconSettings,
  assetError,
  exportFormat,
  canExportPhoto,
  isVideoSelected,
  selectedItemName,
  isExporting,
  exportError,
  videoFormat,
  videoBitrateMbps,
  subtitleBurnInEnabled,
  appliedCueCount,
  hasUnsavedCueEdits,
  videoExportStage,
  videoExportProgress,
  videoExportNotice,
  onUploadLogo,
  onRemoveLogo,
  onUploadIcon,
  onRemoveIcon,
  onUpdateLogoSettings,
  onUpdateIconSettings,
  onChangeExportFormat,
  onExportPhoto,
  onChangeVideoFormat,
  onChangeVideoBitrate,
  onExportVideo,
  onCancelVideoExport,
  onDismissAssetError,
  onDismissExportError,
  onDismissVideoExportNotice,
}: BrandingControlsPanelProps) {
  const logoInputId = useId();
  const iconInputId = useId();
  const logoSizeId = useId();
  const logoOpacityId = useId();
  const iconSizeId = useId();
  const iconOpacityId = useId();
  const formatId = useId();
  const videoFormatId = useId();
  const videoBitrateId = useId();

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);

  const logoDisabled = !logo || !logoSettings.enabled;
  const iconDisabled = !icon || !iconSettings.enabled;

  return (
    <Card>
      <CardHeader>
        <CardTitle asChild>
          <h2>Brand assets &amp; settings</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <section className="space-y-3" aria-label="Brand assets">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Brand assets
          </h3>

          <div className="flex items-center gap-3 rounded-lg border bg-slate-50/70 p-2.5">
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white text-muted-foreground">
              {logo ? (
                <img
                  src={logo.url}
                  alt="Uploaded logo"
                  className="size-full object-contain"
                />
              ) : (
                <Sparkles aria-hidden="true" className="size-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <Label htmlFor={logoInputId} className="text-xs font-semibold">
                Your logo
              </Label>
              <p className="truncate text-[11px] text-muted-foreground">
                {logo ? logo.file.name : 'PNG / SVG recommended'}
              </p>
            </div>
            <input
              id={logoInputId}
              ref={logoInputRef}
              type="file"
              accept="image/*,.svg"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void onUploadLogo(file);
                event.target.value = '';
              }}
              className="sr-only"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isExporting}
              aria-label={logo ? 'Remove logo' : 'Add logo'}
              onClick={() => {
                if (logo) onRemoveLogo();
                else logoInputRef.current?.click();
              }}
            >
              {logo ? 'Remove' : 'Add'}
            </Button>
          </div>

          <div className="flex items-center gap-3 rounded-lg border bg-slate-50/70 p-2.5">
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white text-muted-foreground">
              {icon ? (
                <img
                  src={icon.url}
                  alt="Uploaded watermark icon"
                  className="size-full object-contain"
                />
              ) : (
                <Layers aria-hidden="true" className="size-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <Label htmlFor={iconInputId} className="text-xs font-semibold">
                Watermark icon
              </Label>
              <p className="truncate text-[11px] text-muted-foreground">
                {icon ? icon.file.name : 'PNG / SVG recommended'}
              </p>
            </div>
            <input
              id={iconInputId}
              ref={iconInputRef}
              type="file"
              accept="image/*,.svg"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void onUploadIcon(file);
                event.target.value = '';
              }}
              className="sr-only"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isExporting}
              aria-label={icon ? 'Remove watermark icon' : 'Add watermark icon'}
              onClick={() => {
                if (icon) onRemoveIcon();
                else iconInputRef.current?.click();
              }}
            >
              {icon ? 'Remove' : 'Add'}
            </Button>
          </div>

          {assetError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <span>{assetError}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Dismiss asset error"
                onClick={onDismissAssetError}
              >
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          )}
        </section>

        <section className="space-y-4 border-t pt-4" aria-label="Logo overlay settings">
          <Checkbox
            label="Logo overlay"
            checked={Boolean(logo && logoSettings.enabled)}
            disabled={!logo}
            onChange={(event) =>
              onUpdateLogoSettings({ enabled: event.target.checked })
            }
          />

          <div className={logoDisabled ? 'space-y-3 opacity-50' : 'space-y-3'}>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={logoSizeId} className="text-xs">
                  Logo size
                </Label>
                <output className="font-semibold tabular-nums">
                  {logoSettings.size}%
                </output>
              </div>
              <input
                id={logoSizeId}
                type="range"
                min={4}
                max={60}
                value={logoSettings.size}
                disabled={logoDisabled}
                onChange={(event) =>
                  onUpdateLogoSettings({ size: Number(event.target.value) })
                }
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={logoOpacityId} className="text-xs">
                  Logo opacity
                </Label>
                <output className="font-semibold tabular-nums">
                  {logoSettings.opacity}%
                </output>
              </div>
              <input
                id={logoOpacityId}
                type="range"
                min={5}
                max={100}
                value={logoSettings.opacity}
                disabled={logoDisabled}
                onChange={(event) =>
                  onUpdateLogoSettings({ opacity: Number(event.target.value) })
                }
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Logo position</span>
                <output className="font-semibold text-muted-foreground">
                  {formatPositionLabel(logoSettings.position)}
                </output>
              </div>
              <div
                className="grid max-w-36 grid-cols-3 gap-1.5"
                role="group"
                aria-label="Logo position"
              >
                {WATERMARK_POSITIONS.map((pos) => {
                  const selected = logoSettings.position === pos;
                  return (
                    <Button
                      key={pos}
                      type="button"
                      variant={selected ? 'default' : 'outline'}
                      size="icon"
                      disabled={logoDisabled}
                      aria-pressed={selected}
                      aria-label={`Place logo at ${formatPositionLabel(pos)}`}
                      onClick={() => onUpdateLogoSettings({ position: pos })}
                    >
                      <span aria-hidden="true">•</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4 border-t pt-4" aria-label="Icon watermark settings">
          <Checkbox
            label="Icon watermark"
            checked={Boolean(icon && iconSettings.enabled)}
            disabled={!icon}
            onChange={(event) =>
              onUpdateIconSettings({ enabled: event.target.checked })
            }
          />

          <div className={iconDisabled ? 'space-y-3 opacity-50' : 'space-y-3'}>
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-foreground">
                Icon style
              </span>
              <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Icon watermark style">
                <Button
                  type="button"
                  variant={iconSettings.mode === 'single' ? 'default' : 'outline'}
                  size="sm"
                  disabled={iconDisabled}
                  aria-pressed={iconSettings.mode === 'single'}
                  onClick={() => onUpdateIconSettings({ mode: 'single' })}
                >
                  Single mark
                </Button>
                <Button
                  type="button"
                  variant={iconSettings.mode === 'pattern' ? 'default' : 'outline'}
                  size="sm"
                  disabled={iconDisabled}
                  aria-pressed={iconSettings.mode === 'pattern'}
                  onClick={() => onUpdateIconSettings({ mode: 'pattern' })}
                >
                  Repeating pattern
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={iconSizeId} className="text-xs">
                  Icon size
                </Label>
                <output className="font-semibold tabular-nums">
                  {iconSettings.size}%
                </output>
              </div>
              <input
                id={iconSizeId}
                type="range"
                min={4}
                max={45}
                value={iconSettings.size}
                disabled={iconDisabled}
                onChange={(event) =>
                  onUpdateIconSettings({ size: Number(event.target.value) })
                }
                className="w-full accent-primary"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <Label htmlFor={iconOpacityId} className="text-xs">
                  Icon opacity
                </Label>
                <output className="font-semibold tabular-nums">
                  {iconSettings.opacity}%
                </output>
              </div>
              <input
                id={iconOpacityId}
                type="range"
                min={5}
                max={100}
                value={iconSettings.opacity}
                disabled={iconDisabled}
                onChange={(event) =>
                  onUpdateIconSettings({ opacity: Number(event.target.value) })
                }
                className="w-full accent-primary"
              />
            </div>

            {iconSettings.mode === 'single' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">Icon position</span>
                  <output className="font-semibold text-muted-foreground">
                    {formatPositionLabel(iconSettings.position)}
                  </output>
                </div>
                <div
                  className="grid max-w-36 grid-cols-3 gap-1.5"
                  role="group"
                  aria-label="Icon position"
                >
                  {WATERMARK_POSITIONS.map((pos) => {
                    const selected = iconSettings.position === pos;
                    return (
                      <Button
                        key={pos}
                        type="button"
                        variant={selected ? 'default' : 'outline'}
                        size="icon"
                        disabled={iconDisabled}
                        aria-pressed={selected}
                        aria-label={`Place icon at ${formatPositionLabel(pos)}`}
                        onClick={() => onUpdateIconSettings({ position: pos })}
                      >
                        <span aria-hidden="true">•</span>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-3 border-t pt-4" aria-label="Photo export">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={formatId} className="text-xs font-semibold">
              Save photo as
            </Label>
            <select
              id={formatId}
              value={exportFormat}
              disabled={!canExportPhoto || isExporting}
              onChange={(event) =>
                onChangeExportFormat(
                  event.target.value as BrandingControlsPanelProps['exportFormat'],
                )
              }
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="png">PNG · full quality</option>
              <option value="jpeg">JPG · smaller file</option>
              <option value="webp">WebP · compressed</option>
            </select>
          </div>

          <Button
            type="button"
            variant="default"
            disabled={!canExportPhoto || isExporting}
            onClick={() => void onExportPhoto()}
            className="w-full"
          >
            <Download aria-hidden="true" className="size-4" />
            {!isVideoSelected && isExporting ? 'Exporting photo…' : 'Export branded photo'}
          </Button>
        </section>

        {isVideoSelected && (
          <section className="space-y-3 border-t pt-4" aria-label="Video export">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-foreground">Video export</p>
                {selectedItemName && (
                  <p className="truncate text-[11px] text-muted-foreground">
                    Target: {selectedItemName}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  {subtitleBurnInEnabled
                    ? `Burned-in subtitles: On (${appliedCueCount} applied ${appliedCueCount === 1 ? 'cue' : 'cues'})`
                    : 'Burned-in subtitles: Off (SRT remains downloadable)'}
                </p>
              </div>

              {hasUnsavedCueEdits && (
                <p
                  role="status"
                  className="rounded-md border border-amber-300 bg-amber-50/70 px-2.5 py-2 text-[11px] text-amber-950"
                >
                  Unapplied cue edits are excluded. Export uses your last applied cues.
                </p>
              )}

              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={videoFormatId} className="text-xs font-semibold">
                  Video format
                </Label>
                <select
                  id={videoFormatId}
                  value={videoFormat}
                  disabled={isExporting}
                  onChange={(event) =>
                    onChangeVideoFormat(event.target.value as VideoExportFormat)
                  }
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="auto">Automatic (MP4 or WebM)</option>
                  <option value="mp4">MP4</option>
                  <option value="webm">WebM</option>
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={videoBitrateId} className="text-xs font-semibold">
                  Video quality
                </Label>
                <select
                  id={videoBitrateId}
                  value={String(videoBitrateMbps)}
                  disabled={isExporting}
                  onChange={(event) =>
                    onChangeVideoBitrate(
                      Number(event.target.value) as VideoExportBitrateMbps,
                    )
                  }
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <option value="4">Standard · 4 Mbps</option>
                  <option value="8">High · 8 Mbps</option>
                  <option value="16">Very high · 16 Mbps</option>
                </select>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Keep this tab visible during video export. Export runs in real time.
              </p>

              {isExporting && videoExportStage !== 'idle' && (
                <div className="space-y-1 text-xs text-muted-foreground">
                  <div className="flex items-center justify-between">
                    <span role="status">
                      {videoExportStage === 'preparing'
                        ? 'Preparing export…'
                        : videoExportStage === 'recording'
                        ? 'Recording video…'
                        : 'Finalizing file…'}
                    </span>
                    <span aria-hidden="true">
                      {Math.round(
                        (Number.isFinite(videoExportProgress)
                          ? videoExportProgress
                          : 0) * 100,
                      )}
                      %
                    </span>
                  </div>
                  <progress
                    max={1}
                    value={
                      videoExportStage === 'preparing'
                        ? undefined
                        : Number.isFinite(videoExportProgress)
                        ? videoExportProgress
                        : 0
                    }
                    aria-label="Video export progress"
                    className="h-2 w-full"
                  />
                </div>
              )}

              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="default"
                  disabled={isExporting}
                  onClick={() => void onExportVideo()}
                  className="w-full"
                >
                  <Download aria-hidden="true" className="size-4" />
                  {isExporting ? 'Exporting video…' : 'Export branded video'}
                </Button>
                {isExporting && videoExportStage !== 'idle' && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onCancelVideoExport}
                    className="w-full"
                  >
                    <X aria-hidden="true" className="size-4" />
                    Cancel export
                  </Button>
                )}
              </div>

              {videoExportNotice && (
                <div
                  role="status"
                  className="flex items-start justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 p-3 text-xs text-emerald-950"
                >
                  <span>{videoExportNotice}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Dismiss video export notice"
                    onClick={onDismissVideoExportNotice}
                  >
                    <X aria-hidden="true" className="size-3.5" />
                  </Button>
                </div>
              )}
            </section>
          )}

          {exportError && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <span>{exportError}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Dismiss export error"
                onClick={onDismissExportError}
              >
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          )}
      </CardContent>
    </Card>
  );
}
