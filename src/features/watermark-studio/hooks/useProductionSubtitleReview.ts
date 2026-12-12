import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { translateStudioCues } from '../services/studio-ai-providers.service';
import type { PendingStudioTranslation, ProductionSubtitleWorkflowProps } from '../types/production-subtitles.types';
import type { ExperimentalSubtitleCue, SubtitleCue } from '../types/watermark-studio.types';
import { studioProviderKey, studioTranslationBatches } from '../utils/production-subtitles.utils';

export function useProductionSubtitleReview({
  video, providers, checkingProviders, suspended, refreshProviders, onApply, onExpired, draft, updateDraft,
}: ProductionSubtitleWorkflowProps) {
  const { mutateAsync, reset } = useMutation({ mutationFn: translateStudioCues, retry: false, gcTime: 0, networkMode: 'always' });
  const [selection, setSelection] = useState('');
  const [pending, setPending] = useState<PendingStudioTranslation | null>(null);
  const review = draft.review;
  function setReview(update: (current: ExperimentalSubtitleCue[]) => ExperimentalSubtitleCue[]) {
    updateDraft((current) => ({ ...current, review: update(current.review) }));
  }
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const active = useRef<{ controller: AbortController; providerKey: string } | null>(null);
  const selected = providers.find((provider) => studioProviderKey(provider) === selection);
  const selectedKey = selected ? selection : '';
  const trigger = useRef<HTMLButtonElement | null>(null);
  const statusTarget = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => active.current?.controller.abort(), []);
  useEffect(() => {
    if (pending && (suspended || selectedKey !== pending.providerKey)) setPending(null);
    const job = active.current;
    if (job && (suspended || selectedKey !== job.providerKey)) {
      job.controller.abort();
      setStatus('Translation stopped. The provider may already have received the current batch.');
    }
  }, [pending, selectedKey, suspended]);

  function selectProvider(key: string) {
    setPending(null);
    setSelection(key);
    setError('');
  }

  function requestConsent(source: readonly SubtitleCue[], retry: boolean, button: HTMLButtonElement) {
    if (!selected || active.current || suspended || checkingProviders) return;
    try {
      studioTranslationBatches(source);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Review the Turkish cues before translating.');
      return;
    }
    trigger.current = button;
    setError('');
    setPending({ source, providerKey: selectedKey, retry });
  }

  async function confirmConsent() {
    if (!pending || !selected || pending.providerKey !== selectedKey || active.current || suspended || checkingProviders) return;
    const job = { controller: new AbortController(), providerKey: selectedKey };
    active.current = job;
    setPending(null);
    setBusy(true);
    setError('');
    setStatus(pending.retry ? 'Retrying the selected cue…' : 'Translating Turkish cues…');
    try {
      const result = await mutateAsync({
        provider: selected, source: pending.source,
        clipDurationMs: Math.floor(video.duration * 1000),
        confirmedAt: new Date().toISOString(),
        signal: job.controller.signal,
      });
      if (job.controller.signal.aborted) return;
      if (pending.retry) {
        setReview((current) => current.map((cue) => {
          const translation = result.get(cue.id);
          return translation ? { ...cue, en: translation } : cue;
        }));
      } else {
        setReview(() => pending.source.map((cue) => ({
          id: cue.id, start_ms: cue.startMs, end_ms: cue.endMs, tr: cue.text,
          en: result.get(cue.id) ?? '', timing_adjusted: false,
        })));
      }
      setStatus('English cues are ready for review.');
    } catch (failure) {
      if (job.controller.signal.aborted) return;
      setStatus('');
      if (failure instanceof ApiError && (failure.status === 401 || failure.code === 'CSRF_MISSING')) {
        onExpired?.();
        setError('Sign in again before sending another translation.');
      } else if (failure instanceof ApiError && (failure.status === 409 || [
        'AI_PROVIDER_DESTINATION_BLOCKED', 'AI_PROVIDER_CREDENTIAL_MISSING',
        'AI_PROVIDER_UNSUPPORTED_PROTOCOL', 'AI_PROVIDER_DISABLED',
      ].includes(failure.code))) {
        setSelection('');
        refreshProviders();
        setError('The selected connection is unavailable or changed. Choose a saved model and confirm again.');
      } else if (failure instanceof ApiError && failure.status === 400) {
        setError('The request was rejected. Check the Turkish cue text and the workstation clock, then confirm again.');
      } else if (failure instanceof ApiError && failure.status === 429) {
        setError('Translation is busy or has reached its request limit. Your review draft and applied subtitles were kept.');
      } else if (failure instanceof ApiError && (failure.status === 0 || failure.status === 504)) {
        setError('The request did not complete. The provider may already have received the current batch.');
      } else {
        setError('Translation could not be completed. Your review draft and applied subtitles were kept.');
      }
    } finally {
      if (active.current === job) {
        active.current = null;
        reset();
        setBusy(false);
      }
    }
  }

  function cancel() {
    active.current?.controller.abort();
    setStatus('Translation canceled. The provider may already have received the current batch.');
  }

  function editEnglish(id: string, text: string) {
    setReview((current) => current.map((cue) => cue.id === id ? { ...cue, en: text } : cue));
  }

  function apply() {
    if (active.current || suspended || !review.length) return;
    const applied = onApply(review);
    if (applied) {
      setStatus('Reviewed subtitles applied.');
      setError('');
    } else if (applied === false) {
      setError('Check cue timing and use English text without blank lines.');
    }
  }

  function restoreFocus() {
    const button = trigger.current;
    if (button && !button.disabled && button.isConnected) button.focus();
    else statusTarget.current?.focus();
  }

  return {
    selection, selected, pending, draft: review, busy, status, error, statusTarget,
    selectProvider, requestConsent, confirmConsent, closeConsent: () => setPending(null),
    cancel, editEnglish, apply, restoreFocus,
  };
}
