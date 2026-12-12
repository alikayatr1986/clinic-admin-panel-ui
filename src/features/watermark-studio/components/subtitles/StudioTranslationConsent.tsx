import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import type { StudioTranslationConsentProps } from '../../types/production-subtitles.types';

export function StudioTranslationConsent({
  destination, cueCount, retry, confirmingDisabled, onClose, onConfirm, onRestoreFocus,
}: StudioTranslationConsentProps) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent onCloseAutoFocus={(event) => {
        event.preventDefault();
        requestAnimationFrame(onRestoreFocus);
      }}>
        <DialogTitle>{retry ? 'Authorize cue retry' : 'Authorize translation'}</DialogTitle>
        <DialogDescription>
          This sends the Turkish text and cue IDs for {cueCount} {cueCount === 1 ? 'cue' : 'cues'} to the saved provider below.
          The clinic server receives the clip duration to enforce limits. Video, audio, and cue timestamps stay on this device. Send only approved non-sensitive text.
        </DialogDescription>
        <dl className="space-y-1 break-all text-sm">
          <dt className="font-semibold">Saved model</dt>
          <dd>{destination.name} · {destination.model} · revision {destination.revision}</dd>
          <dt className="font-semibold">Transcript destination</dt>
          <dd dir="ltr">{destination.base_url}</dd>
        </dl>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" disabled={confirmingDisabled} onClick={onConfirm}>Authorize and send</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
