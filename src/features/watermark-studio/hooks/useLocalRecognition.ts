import { useCallback, useEffect, useRef, useState } from 'react';
import type { LocalRecognitionDraft, MediaItem, SubtitleCue } from '../types/watermark-studio.types';
import { localRecognitionEligibility, recognizeTurkishLocally } from '../utils/local-recognition.utils';

export function useLocalRecognition(video: MediaItem, suspended = false, draft?: LocalRecognitionDraft) {
  const activeJob = useRef<AbortController | null>(null);
  const [localCues, setLocalCues] = useState<SubtitleCue[] | null>(null);
  const cues = draft ? draft.cues : localCues;
  const setCues = draft?.setCues ?? setLocalCues;
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  const ineligible = localRecognitionEligibility(video.file, video.duration);

  useEffect(() => () => activeJob.current?.abort(), []);

  async function recognize() {
    if (activeJob.current || ineligible || suspended) return;
    const job = new AbortController();
    activeJob.current = job;
    setRunning(true);
    setMessage('Recognizing Turkish speech on this device…');
    try {
      const result = await recognizeTurkishLocally(video.file, video.duration, job.signal);
      if (job.signal.aborted) return;
      if (result.length) setCues(() => result);
      setMessage(result.length ? 'Turkish cues are ready for review.' : 'No Turkish speech cues were found.');
      return result;
    } catch (error) {
      if (!job.signal.aborted) {
        setMessage(error instanceof Error ? error.message : 'Local recognition failed.');
      }
    } finally {
      if (activeJob.current === job) {
        activeJob.current = null;
        setRunning(false);
      }
    }
  }

  const cancel = useCallback(() => {
    activeJob.current?.abort();
    activeJob.current = null;
    setRunning(false);
    setMessage('Recognition canceled.');
  }, []);

  useEffect(() => {
    if (suspended && activeJob.current) cancel();
  }, [suspended, cancel]);

  function editCue(id: string, text: string) {
    setCues((current) => current?.map((cue) => cue.id === id ? { ...cue, text } : cue) ?? null);
  }

  return { cues, running, message, ineligible, recognize, cancel, editCue };
}
