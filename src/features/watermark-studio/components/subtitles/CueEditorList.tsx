import { useLayoutEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type {
  CueEditorListProps,
  CueEditorPendingFocus,
} from '../../types/watermark-studio.types';
import { parseSrtTimestamp } from '../../utils/srt.utils';

export function CueEditorList({
  appliedCues,
  draftCues,
  draftErrors,
  hasUnsavedEdits,
  onAddCue,
  onUpdateCueDraft,
  onDeleteCue,
  onSplitCue,
  onMergeCueNext,
  onApplyCueEdits,
  onDiscardCueEdits,
  onSeekToCue,
}: CueEditorListProps) {
  const startInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const textAreaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const addButtonRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusRef = useRef<CueEditorPendingFocus | null>(null);
  const draftCuesRef = useRef(draftCues);
  draftCuesRef.current = draftCues;

  function schedulePendingFocus(focus: CueEditorPendingFocus) {
    const before = draftCuesRef.current;
    pendingFocusRef.current = focus;
    // Let React commit the edit before dropping a focus request for a no-op.
    requestAnimationFrame(() => {
      if (draftCuesRef.current === before && pendingFocusRef.current === focus) {
        pendingFocusRef.current = null;
      }
    });
  }

  useLayoutEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;

    if (pending.type === 'added') {
      const addedCue = draftCues[pending.prevLength];
      if (addedCue) {
        startInputRefs.current.get(addedCue.id)?.focus();
      }
      return;
    }

    if (pending.type === 'split') {
      const targetCue = draftCues[pending.index + 1] ?? draftCues[pending.index];
      if (targetCue) {
        textAreaRefs.current.get(targetCue.id)?.focus();
      }
      return;
    }

    if (pending.type === 'merge') {
      textAreaRefs.current.get(pending.cueId)?.focus();
      return;
    }

    if (pending.type === 'delete') {
      if (draftCues.length === 0) {
        addButtonRef.current?.focus();
        return;
      }
      const nextIndex = Math.min(pending.index, draftCues.length - 1);
      const nextCue = draftCues[nextIndex];
      if (nextCue) {
        textAreaRefs.current.get(nextCue.id)?.focus();
      }
    }
  }, [draftCues]);

  const hasValidationErrors = Object.keys(draftErrors).length > 0;

  return (
    <section aria-label="Cue editor" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Cue editor
          </h3>
          {hasUnsavedEdits && (
            <Badge variant="outline">Unsaved edits</Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            ref={addButtonRef}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              schedulePendingFocus({
                type: 'added',
                prevLength: draftCues.length,
              });
              onAddCue();
            }}
          >
            Add cue
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!hasUnsavedEdits || hasValidationErrors}
            onClick={onApplyCueEdits}
          >
            Apply edits
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasUnsavedEdits}
            onClick={onDiscardCueEdits}
          >
            Discard edits
          </Button>
        </div>
      </div>

      {draftCues.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-slate-50/70 px-4 py-6 text-center text-xs text-muted-foreground">
          No subtitles loaded for this video yet. Import a UTF-8 .srt file or click Add cue to create subtitles offline.
        </p>
      ) : (
        <ol
          aria-label="Editable subtitle cues"
          className="max-h-96 space-y-3 overflow-y-auto pr-1"
        >
          {draftCues.map((draft, index) => {
            const cueNumber = index + 1;
            const appliedCue = appliedCues?.find((cue) => cue.id === draft.id);
            const fieldErrors = draftErrors[draft.id] ?? {};
            const startId = `cue-start-${draft.id}`;
            const endId = `cue-end-${draft.id}`;
            const textId = `cue-text-${draft.id}`;
            const startErrId = `${startId}-err`;
            const endErrId = `${endId}-err`;
            const textErrId = `${textId}-err`;

            const parsedStartMs = parseSrtTimestamp(draft.startText);
            const parsedEndMs = parseSrtTimestamp(draft.endText);
            const canSeek = parsedStartMs !== null;
            const canSplit =
              parsedStartMs !== null &&
              parsedEndMs !== null &&
              parsedEndMs - parsedStartMs >= 2;
            const canMergeNext = index < draftCues.length - 1;

            return (
              <li
                key={draft.id}
                className="space-y-2.5 rounded-lg border bg-slate-50/70 p-3 text-xs"
              >
                {appliedCue?.sourceText && (
                  <div className="space-y-1">
                    <p lang={appliedCue.sourceLanguage ?? undefined}>{appliedCue.sourceText}</p>
                    <Badge variant="outline">{appliedCue.reviewStatus === 'reviewed' ? 'Reviewed' : 'Needs review'}</Badge>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    Cue {cueNumber}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canSeek}
                      aria-label={`Seek to cue ${cueNumber}`}
                      onClick={() => {
                        if (parsedStartMs !== null) {
                          onSeekToCue(parsedStartMs);
                        }
                      }}
                    >
                      Seek
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canSplit}
                      aria-label={`Split cue ${cueNumber}`}
                      onClick={() => {
                        schedulePendingFocus({ type: 'split', index });
                        onSplitCue(draft.id);
                      }}
                    >
                      Split
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canMergeNext}
                      aria-label={`Merge cue ${cueNumber} with next`}
                      onClick={() => {
                        schedulePendingFocus({
                          type: 'merge',
                          cueId: draft.id,
                        });
                        onMergeCueNext(draft.id);
                      }}
                    >
                      Merge next
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={`Delete cue ${cueNumber}`}
                      onClick={() => {
                        schedulePendingFocus({ type: 'delete', index });
                        onDeleteCue(draft.id);
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={startId} className="text-xs">
                      Start (Cue {cueNumber})
                    </Label>
                    <Input
                      ref={(el) => {
                        if (el) startInputRefs.current.set(draft.id, el);
                        else startInputRefs.current.delete(draft.id);
                      }}
                      id={startId}
                      type="text"
                      value={draft.startText}
                      aria-invalid={Boolean(fieldErrors.startText)}
                      aria-describedby={
                        fieldErrors.startText ? startErrId : undefined
                      }
                      onChange={(event) =>
                        onUpdateCueDraft(draft.id, {
                          startText: event.target.value,
                        })
                      }
                      className="h-8 font-mono text-xs"
                    />
                    {fieldErrors.startText && (
                      <p
                        id={startErrId}
                        role="alert"
                        className="text-[11px] font-medium text-destructive"
                      >
                        {fieldErrors.startText}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={endId} className="text-xs">
                      End (Cue {cueNumber})
                    </Label>
                    <Input
                      id={endId}
                      type="text"
                      value={draft.endText}
                      aria-invalid={Boolean(fieldErrors.endText)}
                      aria-describedby={
                        fieldErrors.endText ? endErrId : undefined
                      }
                      onChange={(event) =>
                        onUpdateCueDraft(draft.id, {
                          endText: event.target.value,
                        })
                      }
                      className="h-8 font-mono text-xs"
                    />
                    {fieldErrors.endText && (
                      <p
                        id={endErrId}
                        role="alert"
                        className="text-[11px] font-medium text-destructive"
                      >
                        {fieldErrors.endText}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor={textId} className="text-xs">
                    Text (Cue {cueNumber})
                  </Label>
                  <Textarea
                    ref={(el) => {
                      if (el) textAreaRefs.current.set(draft.id, el);
                      else textAreaRefs.current.delete(draft.id);
                    }}
                    id={textId}
                    rows={2}
                    value={draft.text}
                    aria-invalid={Boolean(fieldErrors.text)}
                    aria-describedby={fieldErrors.text ? textErrId : undefined}
                    onChange={(event) =>
                      onUpdateCueDraft(draft.id, { text: event.target.value })
                    }
                    className="min-h-14 text-xs"
                  />
                  {fieldErrors.text && (
                    <p
                      id={textErrId}
                      role="alert"
                      className="text-[11px] font-medium text-destructive"
                    >
                      {fieldErrors.text}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
