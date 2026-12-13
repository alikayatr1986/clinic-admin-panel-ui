import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useLocalRecognition } from '../../hooks/useLocalRecognition';
import type { LocalRecognitionControlsProps, LocalRecognitionPanelProps } from '../../types/watermark-studio.types';
import { formatSrtTimestamp } from '../../utils/srt.utils';

export function LocalRecognitionPanel({ video, onSeek }: LocalRecognitionPanelProps) {
  const job = useLocalRecognition(video);
  return <LocalRecognitionControls job={job} onSeek={onSeek} />;
}

export function LocalRecognitionControls({ job, onSeek, disabled = false, showRecognition = true, secondary = false }: LocalRecognitionControlsProps) {
  return (
    <section aria-labelledby="turkish-recognition-heading" className="space-y-3 rounded-xl border p-4 text-sm">
      <h2 id="turkish-recognition-heading" className="font-semibold">{showRecognition ? 'Local Turkish recognition' : 'Turkish subtitle draft'}</h2>
      {showRecognition && <p>Review the recognized Turkish text and estimated cue boundaries against the selected video.</p>}
      {showRecognition && <div className="flex flex-wrap gap-2">
        <Button type="button" variant={secondary ? 'outline' : 'default'} disabled={disabled || job.running || !!job.ineligible} onClick={() => void job.recognize()}>
          Recognize Turkish speech
        </Button>
        {job.running && <Button type="button" variant="outline" onClick={job.cancel}>Cancel recognition</Button>}
      </div>}
      {showRecognition && (job.ineligible || job.message) && <p role="status">{job.ineligible ?? job.message}</p>}
      {!!job.cues?.length && (
        <div className="grid gap-3 md:grid-cols-2">
          {job.cues.map((cue) => (
            <div key={cue.id} className="space-y-1">
              <Button type="button" size="sm" variant="outline" onClick={() => onSeek(cue.startMs)}>
                Seek to {formatSrtTimestamp(cue.startMs)}
              </Button>
              <label htmlFor={cue.id} className="block">Turkish cue ending at {formatSrtTimestamp(cue.endMs)}</label>
              <Textarea
                id={cue.id}
                lang="tr"
                maxLength={3200}
                disabled={disabled || job.running}
                value={cue.text}
                onChange={(event) => job.editCue(cue.id, event.target.value)}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
