import { useId, useRef, useState } from 'react';
import { Film, Trash2, Upload, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { MediaLibraryPanelProps } from '../../types/watermark-studio.types';
import { readableFileSize } from '../../utils/media-loader.utils';

export function MediaLibraryPanel({
  items,
  selectedId,
  errorMessage,
  isBusy,
  onAddFiles,
  onSelectItem,
  onRemoveItem,
  onClearAll,
  onDismissError,
}: MediaLibraryPanelProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    void onAddFiles(files);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle asChild>
            <h2>Media library</h2>
          </CardTitle>
          <Badge variant="secondary">{items.length}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            if (!isBusy) handleFiles(event.dataTransfer.files);
          }}
          className={cn(
            'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center transition-colors',
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-slate-300 bg-slate-50/70',
          )}
        >
          <div className="flex size-10 items-center justify-center rounded-lg bg-white text-primary shadow-xs">
            <Upload aria-hidden="true" className="size-5" />
          </div>
          <Label htmlFor={inputId} className="cursor-pointer text-sm font-semibold">
            Drop photos and videos here
          </Label>
          <p className="text-xs text-muted-foreground">
            JPEG, PNG, WebP, MP4, WebM, MOV · processed locally
          </p>
          <input
            id={inputId}
            ref={inputRef}
            type="file"
            accept="image/*,video/*,.mov,.mkv,.mp4,.webm"
            multiple
            tabIndex={-1}
            disabled={isBusy}
            onChange={(event) => handleFiles(event.target.files)}
            className="sr-only"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
          >
            Browse media
          </Button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
          >
            <span>{errorMessage}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Dismiss media error"
              onClick={onDismissError}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Loaded files
            </span>
            {items.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={onClearAll}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Clear all
              </Button>
            )}
          </div>

          {items.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              Your loaded photos and videos will appear here.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto" aria-label="Loaded media items">
              {items.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <li
                    key={item.id}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border p-1.5 transition-colors',
                      isSelected
                        ? 'border-primary/50 bg-primary/5'
                        : 'border-transparent hover:bg-slate-50',
                    )}
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      className="h-auto min-w-0 flex-1 justify-start gap-2.5 px-1.5 py-1 text-left"
                      aria-pressed={isSelected}
                      aria-label={`Preview ${item.file.name}`}
                      onClick={() => onSelectItem(item.id)}
                    >
                      {item.kind === 'video' ? (
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-slate-100 text-primary">
                          <Film aria-hidden="true" className="size-4" />
                        </span>
                      ) : (
                        <img
                          src={item.url}
                          alt=""
                          className="size-9 shrink-0 rounded-md bg-slate-100 object-cover"
                        />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {item.file.name}
                        </span>
                        <span className="block text-[11px] text-muted-foreground">
                          {item.width} × {item.height} · {readableFileSize(item.file.size)}
                        </span>
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${item.file.name}`}
                      disabled={isBusy}
                      onClick={() => onRemoveItem(item.id)}
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
