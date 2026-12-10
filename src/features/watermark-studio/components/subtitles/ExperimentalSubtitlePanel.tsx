import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useStudioAIProviders } from "../../hooks/useStudioAIProviders";
import { generateExperimentalSubtitles } from "../../services/experimental-subtitles.service";
import type {
  ExperimentalSubtitleCue,
  ExperimentalSubtitlePanelProps,
  StudioTranslationConnection,
} from "../../types/watermark-studio.types";

export function ExperimentalSubtitlePanel({
  file,
  isReauthenticating = false,
  onSeek,
  onApply,
}: ExperimentalSubtitlePanelProps) {
  const [token, setToken] = useState("");
  const [authorized, setAuthorized] = useState(false);
  const [asr, setAsr] = useState("turbo");
  const [selection, setSelection] = useState("");
  const [model, setModel] = useState("");
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [cues, setCues] = useState<ExperimentalSubtitleCue[]>([]);
  const active = useRef<AbortController | null>(null);

  const providers = useStudioAIProviders(!isReauthenticating);
  const availableProviders = providers.isError ? [] : providers.data?.data ?? [];
  const selected = availableProviders.find((provider) => `${provider.id}:${provider.revision}` === selection);
  const connection: StudioTranslationConnection | null = selection === "legacy" && model
    ? { provider: "legacy", model }
    : selected ? { provider: "saved", id: selected.id, revision: selected.revision } : null;
  const destination = selected ? selected.base_url : connection?.provider === "legacy"
    ? "FreeModel and its upstream provider" : null;
  const canGenerate = Boolean(connection && authorized && token && !busy && !isReauthenticating && (!providers.isFetching || selection === "legacy"));

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (selection !== "legacy" && !selected) setAuthorized(false);
  }, [selection, selected]);
  useEffect(() => {
    if (isReauthenticating) {
      active.current?.abort();
      setAuthorized(false);
      setToken("");
    }
  }, [isReauthenticating]);
  useEffect(() => {
    if (!busy) return;
    const start = performance.now();
    const timer = window.setInterval(
      () => setElapsed(Math.floor((performance.now() - start) / 1000)),
      250,
    );
    return () => window.clearInterval(timer);
  }, [busy]);

  async function generate(cue?: ExperimentalSubtitleCue) {
    if (!canGenerate || !connection || active.current) return;
    setAuthorized(false);
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setElapsed(0);
    setStage("Starting");
    setError("");
    try {
      const input = cue
        ? new File([JSON.stringify({ id: cue.id, tr: cue.tr })], "cue.json")
        : file;
      const result = await generateExperimentalSubtitles(
        input,
        token,
        asr,
        connection,
        controller.signal,
        setStage,
        !!cue,
      );
      if (!controller.signal.aborted) {
        if (cue) {
          const translation = result.find((item) => item.id === cue.id)?.en;
          if (!translation)
            throw new Error("The translation did not match the selected cue.");
          setCues((previous) =>
            previous.map((item) =>
              item.id === cue.id ? { ...item, en: translation } : item,
            ),
          );
        } else setCues(result);
        setStage("Ready for bilingual review");
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(
          failure instanceof Error ? failure.message : "Generation failed.",
        );
        setStage("");
      }
    } finally {
      if (controller.signal.aborted) setStage("Cancelled");
      active.current = null;
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Automatic subtitles"
      className="space-y-3 rounded-xl border p-4"
    >
      <h2 className="font-semibold">Automatic subtitles · Experimental</h2>
      <p className="text-sm text-muted-foreground">
        Turkish → English. Video and audio stay on this computer. Translation sends transcript text to the selected provider. Use approved public or non-sensitive recordings.
      </p>
      <label className="block text-sm">
        Local session token
        <Input
          type="password"
          autoComplete="off"
          value={token}
          disabled={busy || isReauthenticating}
          onChange={(event) => setToken(event.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          Speech recognition
          <select
            className="rounded-md border bg-background p-2"
            value={asr}
            disabled={busy || isReauthenticating}
            onChange={(event) => setAsr(event.target.value)}
          >
            <option value="turbo">Whisper Turbo</option>
            <option value="large">Whisper Large-v3</option>
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm">
          Translation provider
          <select
            className="min-w-0 max-w-full rounded-md border bg-background p-2"
            value={selected || selection === "legacy" ? selection : ""}
            disabled={busy || isReauthenticating}
            onChange={(event) => {
              setSelection(event.target.value);
              setModel("");
              setAuthorized(false);
            }}
          >
            <option value="">Choose a provider</option>
            {availableProviders.map((provider) => (
              <option key={provider.id} value={`${provider.id}:${provider.revision}`}>
                {provider.name} · {provider.model}
              </option>
            ))}
            <option value="legacy">Legacy FreeModel</option>
          </select>
        </label>
        {selection === "legacy" && <label className="grid gap-1 text-sm">
          Legacy translation model
          <select
            className="rounded-md border bg-background p-2"
            value={model}
            disabled={busy || isReauthenticating}
            onChange={(event) => {
              setModel(event.target.value);
              setAuthorized(false);
            }}
          >
            <option value="">Choose a model</option>
            <option value="claude-haiku-5.5">Claude Haiku 5.5</option>
            <option value="deepseek-v4.1-flash-1017">DeepSeek V4.1 Flash</option>
            <option value="gpt-6-luna">GPT-6 Luna</option>
          </select>
        </label>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={busy || providers.isFetching || isReauthenticating} onClick={() => {
          setAuthorized(false);
          void providers.refetch();
        }}>Refresh providers</Button>
        {providers.isFetching && <p role="status" className="text-sm">Checking saved providers…</p>}
        {providers.isError && <p role="alert" className="text-sm">
          {providers.error instanceof ApiError && providers.error.status === 404
            ? "Saved provider connections are unavailable for this launch."
            : "Could not load saved providers. Refresh and try again."}
        </p>}
        {providers.isSuccess && availableProviders.length === 0 && <p className="text-sm">
          Activate a verified connection in AI Provider Settings to use it here.
        </p>}
      </div>
      {selection && selection !== "legacy" && !selected && !providers.isFetching && <p role="alert" className="text-sm">
        The selected revision is unavailable. Choose a provider again.
      </p>}
      {destination && <p className="break-words text-sm">Transcript destination: {destination}.</p>}
      <label className="flex gap-2 text-sm">
        <input
          type="checkbox"
          checked={Boolean(connection && authorized)}
          disabled={!connection || busy || isReauthenticating}
          onChange={(event) => setAuthorized(event.target.checked)}
        />
        I authorize sending this non-sensitive transcript to the selected destination for this request.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!canGenerate}
          onClick={() => void generate()}
        >
          {error ? "Retry generation" : "Generate English subtitles"}
        </Button>
        {busy && (
          <Button
            type="button"
            variant="outline"
            onClick={() => active.current?.abort()}
          >
            Cancel generation
          </Button>
        )}
      </div>
      <div role="status">
        {stage}
        {busy && (
          <>
            {" "}
            · {elapsed}s{" "}
            <progress aria-label="Subtitle generation in progress" />
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {cues.map((cue, index) => (
        <fieldset key={cue.id} className="space-y-2 rounded-md border p-3">
          <legend className="text-sm">Cue {index + 1} · Needs review</legend>
          <p lang="tr">{cue.tr}</p>
          {cue.timing_adjusted && (
            <p className="text-sm">
              {cue.timing_source === "activity-window-estimate"
                ? "Activity-window estimate."
                : "Whisper timing on the video clock."}{" "}
              Check against playback.
            </p>
          )}
          {cue.review_flags?.includes("possible-intro-outro-hallucination") && (
            <p className="text-sm">
              Possible recognition error near an intro or outro. Listen before
              approving.
            </p>
          )}
          <label className="block text-sm">
            English translation
            <Textarea
              value={cue.en}
              onChange={(event) =>
                setCues(
                  cues.map((c) =>
                    c.id === cue.id ? { ...c, en: event.target.value } : c,
                  ),
                )
              }
            />
          </label>
          <div className="flex flex-wrap items-end gap-2">
            {(["start_ms", "end_ms"] as const).map((field) => (
              <label key={field} className="text-sm">
                {field === "start_ms" ? "Start (ms)" : "End (ms)"}
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={cue[field]}
                  onChange={(event) =>
                    setCues(
                      cues.map((c) =>
                        c.id === cue.id
                          ? { ...c, [field]: Number(event.target.value) }
                          : c,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <Button
              type="button"
              variant="outline"
              onClick={() => onSeek(cue.start_ms)}
            >
              Seek to draft cue
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!canGenerate}
              onClick={() => void generate(cue)}
            >
              Regenerate translation
            </Button>
          </div>
        </fieldset>
      ))}
      {!!cues.length && (
        <p className="text-sm text-muted-foreground">
          Applying reviewed cues replaces this video’s current subtitle track.
        </p>
      )}
      {!!cues.length && (
        <Button
          type="button"
          disabled={busy}
          onClick={() => {
            if (onApply(cues)) {
              setCues([]);
              setStage("Reviewed subtitles applied");
              setError("");
            } else
              setError(
                "Review cue timing, text, and video duration before applying.",
              );
          }}
        >
          Approve and apply subtitles
        </Button>
      )}
    </section>
  );
}
