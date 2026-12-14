import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useLocalRecognition } from "../../hooks/useLocalRecognition";
import { useStudioTranscription } from "../../hooks/useStudioTranscription";
import { useProductionSubtitleReview } from "../../hooks/useProductionSubtitleReview";
import type { ProductionSubtitleWorkflowProps } from "../../types/production-subtitles.types";
import { ManualSrtProvider } from "../../utils/subtitle-providers.utils";
import {
  STUDIO_TRANSCRIPTION_MAX_BYTES,
  STUDIO_TRANSCRIPTION_MAX_SECONDS,
  STUDIO_TRANSLATION_MAX_SECONDS,
  studioProviderKey,
  studioTranscriptionErrorMessage,
  studioTranslationBatches,
} from "../../utils/production-subtitles.utils";
import { formatSrtTimestamp } from "../../utils/srt.utils";
import { LocalRecognitionControls } from "./LocalRecognitionPanel";
import { StudioTranscriptionConsent } from "./StudioTranscriptionConsent";
import { StudioTranslationConsent } from "./StudioTranslationConsent";

export function ProductionSubtitleWorkflow(
  props: ProductionSubtitleWorkflowProps,
) {
  const {
    video,
    providers,
    transcriptionProviders,
    suspended,
    checkingProviders,
    checkingTranscriptionProviders,
    onSeek,
    refreshProviders,
    recognitionEnabled = false,
    transcriptionEnabled = false,
    onExpired,
  } = props;
  const maxDuration = STUDIO_TRANSLATION_MAX_SECONDS;
  const eligibleDuration =
    Number.isFinite(video.duration) &&
    Math.floor(video.duration * 1000) > 0 &&
    video.duration <= maxDuration;
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState("");
  const importJob = useRef<AbortController | null>(null);
  const transcriptionJob = useRef<AbortController | null>(null);
  const [transcriptionSelection, setTranscriptionSelection] = useState("");
  const [pendingTranscription, setPendingTranscription] = useState(false);
  const [transcriptionStatus, setTranscriptionStatus] = useState("");
  const [transcriptionError, setTranscriptionError] = useState("");
  const transcription = useStudioTranscription();
  const selectedTranscriptionProvider = transcriptionProviders.find(
    (provider) => studioProviderKey(provider) === transcriptionSelection,
  );
  useEffect(() => () => importJob.current?.abort(), []);
  useEffect(() => () => transcriptionJob.current?.abort(), []);
  useEffect(() => {
    if (suspended && importJob.current) {
      importJob.current.abort();
      setImportMessage("Import canceled when the session was suspended.");
    }
  }, [suspended]);
  useEffect(() => {
    if (suspended && transcriptionJob.current) {
      transcriptionJob.current.abort();
      transcriptionJob.current = null;
      setTranscriptionStatus("Transcription canceled when the session was suspended.");
    }
  }, [suspended]);
  const source = useLocalRecognition(video, suspended, {
    cues: props.draft.source,
    setCues: (update) =>
      props.updateDraft((current) => ({
        ...current,
        source: update(current.source),
      })),
  });
  const review = useProductionSubtitleReview(props);
  const locked = suspended || review.busy || source.running || importing || transcription.isPending;
  async function importTurkishSrt(file: File) {
    if (locked || importJob.current || !eligibleDuration) return;
    if (file.size === 0 || file.size > 64 * 1024) {
      setImportMessage("Choose a non-empty SRT file up to 64 KiB.");
      return;
    }
    const job = new AbortController();
    importJob.current = job;
    setImporting(true);
    setImportMessage("Reading Turkish subtitles…");
    try {
      const { segments, errors, overlaps } =
        await ManualSrtProvider.getSubtitles({
          file,
          durationMs: Math.floor(video.duration * 1000),
          signal: job.signal,
        });
      if (job.signal.aborted) return;
      if (overlaps.length || errors.length || !segments.length) {
        setImportMessage(
          "Choose an SRT with valid, non-overlapping cues inside the video duration.",
        );
        return;
      }
      const cues = segments.map(({ id, text, startMs, endMs }) => ({
        id,
        text,
        startMs,
        endMs,
      }));
      studioTranslationBatches(cues);
      props.updateDraft((current) => ({ ...current, source: cues }));
      setImportMessage("Turkish cues imported. Review them before sending.");
    } catch (error) {
      if (!job.signal.aborted)
        setImportMessage(
          error instanceof Error
            ? error.message
            : "Unable to open the Turkish SRT.",
        );
    } finally {
      if (importJob.current === job) {
        importJob.current = null;
        setImporting(false);
      }
    }
  }
  const sourceChanged =
    review.draft.length > 0 &&
    (source.cues?.length !== review.draft.length ||
      review.draft.some(({ id, tr, start_ms, end_ms }, index) => {
        const current = source.cues?.[index];
        return (
          !current ||
          current.id !== id ||
          current.text !== tr ||
          current.startMs !== start_ms ||
          current.endMs !== end_ms
        );
      }));
  const sendDisabled =
    locked ||
    checkingProviders ||
    !review.selected ||
    !eligibleDuration ||
    typeof globalThis.crypto?.randomUUID !== "function";

  const eligibleForAPITranscription = Number.isFinite(video.duration) && video.duration > 0 &&
    video.duration <= STUDIO_TRANSCRIPTION_MAX_SECONDS && video.file.size > 0 &&
    video.file.size <= STUDIO_TRANSCRIPTION_MAX_BYTES;

  function generateSubtitles() {
    if (!transcriptionEnabled || locked || checkingTranscriptionProviders || !selectedTranscriptionProvider ||
        !eligibleForAPITranscription || typeof globalThis.crypto?.randomUUID !== "function") return;
    setTranscriptionError("");
    setPendingTranscription(true);
  }

  async function confirmTranscription() {
    const provider = selectedTranscriptionProvider;
    if (!pendingTranscription || !provider || transcriptionJob.current || locked || checkingTranscriptionProviders) return;
    const controller = new AbortController();
    transcriptionJob.current = controller;
    setPendingTranscription(false);
    setTranscriptionError("");
    setTranscriptionStatus("Extracting audio and generating Turkish cues…");
    try {
      const result = await transcription.mutateAsync({
        provider, video, signal: controller.signal, confirmedAt: new Date().toISOString(),
      });
      if (controller.signal.aborted) return;
      props.updateDraft((current) => ({ ...current, source: result.cues }));
      setTranscriptionStatus(`Turkish cues ready (${result.cues.length}). Review the text and timing before translating.`);
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiError && error.status === 401) onExpired?.();
        setTranscriptionStatus("");
        setTranscriptionError(error instanceof ApiError
          ? studioTranscriptionErrorMessage(error.code, error.status)
          : "Speech recognition could not be completed. Your current subtitles were kept.");
      }
    } finally {
      if (transcriptionJob.current === controller) transcriptionJob.current = null;
      transcription.reset();
    }
  }

  function cancelTranscription() {
    transcriptionJob.current?.abort();
    transcriptionJob.current = null;
    setPendingTranscription(false);
    setTranscriptionStatus("Transcription canceled. The provider may already have received the audio.");
  }

  return (
    <div className="space-y-4">
      <label className="grid gap-1">
        Import Turkish SRT for translation
        <Input
          type="file"
          accept=".srt,application/x-subrip,text/plain"
          disabled={locked || !eligibleDuration}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void importTurkishSrt(file);
          }}
        />
      </label>
      {!recognitionEnabled && !transcriptionEnabled && (
        <p>Video-to-subtitles generation is disabled on this deployment. You can still import a Turkish SRT.</p>
      )}
      {!eligibleDuration && (
        <p>Choose a clip up to {maxDuration} seconds for AI translation.</p>
      )}
      {importMessage && <p role="status">{importMessage}</p>}
      {transcriptionEnabled && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 max-w-full gap-1">
            Speech-to-text model
            <select
              className="min-w-0 max-w-full rounded-md border bg-background p-2"
              value={selectedTranscriptionProvider ? transcriptionSelection : ""}
              disabled={locked || checkingTranscriptionProviders || !transcriptionProviders.length}
              onChange={(event) => {
                setPendingTranscription(false);
                setTranscriptionSelection(event.target.value);
              }}
            >
              <option value="">Choose a speech model</option>
              {transcriptionProviders.map((provider) => {
                const key = studioProviderKey(provider);
                return <option key={key} value={key}>{provider.name} · {provider.model}</option>;
              })}
            </select>
          </label>
          {!checkingTranscriptionProviders && transcriptionProviders.length === 0 && (
            <p role="status">Add, test, and activate Deepgram Speech-to-Text in Settings → AI Providers.</p>
          )}
          {selectedTranscriptionProvider && <p className="max-w-full break-all text-muted-foreground" dir="ltr">{selectedTranscriptionProvider.base_url}</p>}
        </div>
      )}
      {(recognitionEnabled || transcriptionEnabled || source.cues?.length) ? (
        <LocalRecognitionControls
          job={source}
          onSeek={onSeek}
          disabled={locked}
          showRecognition={recognitionEnabled}
          secondary
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 max-w-full gap-1">
          Translation model
          <select
            className="min-w-0 max-w-full rounded-md border bg-background p-2"
            value={review.selected ? review.selection : ""}
            disabled={locked || checkingProviders || !providers.length}
            onChange={(event) => review.selectProvider(event.target.value)}
          >
            <option value="">Choose a saved model</option>
            {providers.map((provider) => {
              const key = studioProviderKey(provider);
              return (
                <option key={key} value={key}>
                  {provider.name} · {provider.model}
                </option>
              );
            })}
          </select>
        </label>
        <Button
          type="button"
          variant="outline"
          disabled={locked || checkingProviders}
          onClick={refreshProviders}
        >
          Refresh saved models
        </Button>
      </div>
      {review.selection && !review.selected && !checkingProviders && (
        <p role="status">
          The selected revision is unavailable. Choose a saved model again.
        </p>
      )}
      {review.selected && (
        <p className="break-all">
          Transcript destination{" "}
          <span dir="ltr">{review.selected.base_url}</span>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {transcriptionEnabled && (
          <Button
            type="button"
            disabled={locked || checkingTranscriptionProviders || !selectedTranscriptionProvider || !eligibleForAPITranscription}
            onClick={generateSubtitles}
          >
            Generate subtitles
          </Button>
        )}
        {transcription.isPending && (
          <Button type="button" variant="outline" onClick={cancelTranscription}>
            Cancel generation
          </Button>
        )}
        {recognitionEnabled && <span className="self-center text-xs text-muted-foreground">Local recognition is available as a fallback.</span>}
        <Button
          type="button"
          variant={recognitionEnabled ? "outline" : "default"}
          disabled={sendDisabled || !source.cues?.length}
          onClick={(event) =>
            review.requestConsent(source.cues ?? [], false, event.currentTarget)
          }
        >
          Translate Turkish cues
        </Button>
        {review.busy && (
          <Button type="button" variant="outline" onClick={review.cancel}>
            Cancel translation
          </Button>
        )}
      </div>
      <div ref={review.statusTarget} tabIndex={-1} role="status">
        {review.status}
      </div>
      {transcriptionStatus && <p role="status">{transcriptionStatus}</p>}
      {transcriptionError && <p role="alert">{transcriptionError}</p>}
      {transcriptionEnabled && !eligibleForAPITranscription && (
        <p role="status">API transcription supports video up to {STUDIO_TRANSCRIPTION_MAX_SECONDS} seconds and 64 MiB.</p>
      )}
      {review.error && <p role="alert">{review.error}</p>}
      {review.draft.map((cue, index) => (
        <fieldset key={cue.id} className="space-y-2 rounded-md border p-3">
          <legend className="font-medium">Review cue {index + 1}</legend>
          <p>
            {formatSrtTimestamp(cue.start_ms)} –{" "}
            {formatSrtTimestamp(cue.end_ms)}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <p lang="tr">{cue.tr}</p>
            <label className="block">
              English translation
              <Textarea
                lang="en"
                maxLength={1600}
                value={cue.en}
                disabled={locked}
                onChange={(event) =>
                  review.editEnglish(cue.id, event.target.value)
                }
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onSeek(cue.start_ms)}
            >
              Seek to review cue
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={sendDisabled || sourceChanged}
              onClick={(event) =>
                review.requestConsent(
                  [
                    {
                      id: cue.id,
                      startMs: cue.start_ms,
                      endMs: cue.end_ms,
                      text: cue.tr,
                    },
                  ],
                  true,
                  event.currentTarget,
                )
              }
            >
              Retry cue {index + 1}
            </Button>
          </div>
        </fieldset>
      ))}
      {!!review.draft.length && (
        <div className="space-y-2">
          {sourceChanged ? (
            <p role="status">
              Turkish cues changed. Translate the updated cues before applying
              this draft.
            </p>
          ) : (
            <p>
              Applying reviewed cues replaces this video’s current subtitle
              track.
            </p>
          )}
          <Button
            type="button"
            disabled={locked || sourceChanged}
            onClick={review.apply}
          >
            Apply reviewed subtitles
          </Button>
        </div>
      )}
      {review.pending &&
        review.selected &&
        review.pending.providerKey === studioProviderKey(review.selected) &&
        !suspended && (
          <StudioTranslationConsent
            destination={review.selected}
            cueCount={review.pending.source.length}
            retry={review.pending.retry}
            confirmingDisabled={checkingProviders}
            onClose={review.closeConsent}
            onConfirm={() => void review.confirmConsent()}
            onRestoreFocus={review.restoreFocus}
          />
        )}
      {pendingTranscription && selectedTranscriptionProvider && !suspended && (
        <StudioTranscriptionConsent
          destination={selectedTranscriptionProvider}
          confirmingDisabled={checkingTranscriptionProviders || transcription.isPending}
          onClose={() => setPendingTranscription(false)}
          onConfirm={() => void confirmTranscription()}
        />
      )}
    </div>
  );
}
