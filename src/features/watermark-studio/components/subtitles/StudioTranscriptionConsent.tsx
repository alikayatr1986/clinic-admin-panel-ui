import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import type { StudioTranscriptionConsentProps } from '../../types/production-subtitles.types';

export function StudioTranscriptionConsent({ destination, confirmingDisabled, onClose, onConfirm }: StudioTranscriptionConsentProps) {
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent>
        <DialogTitle>Authorize Turkish speech recognition</DialogTitle>
        <DialogDescription>
          The selected video will be uploaded to the clinic server to extract its audio. The audio will be sent to the speech provider below for Turkish transcription. The provider does not receive the video file. Only continue with recordings approved for this provider.
        </DialogDescription>
        <dl className="space-y-1 break-all text-sm">
          <dt className="font-semibold">Speech-to-text provider</dt>
          <dd>{destination.name} · {destination.model} · revision {destination.revision}</dd>
          <dt className="font-semibold">Provider destination</dt>
          <dd dir="ltr">{destination.base_url}</dd>
        </dl>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={confirmingDisabled} onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={confirmingDisabled} onClick={onConfirm}>Authorize audio transcription</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
