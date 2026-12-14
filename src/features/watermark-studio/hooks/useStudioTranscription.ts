import { useMutation } from '@tanstack/react-query';
import { transcribeStudioVideo } from '../services/studio-ai-providers.service';

export function useStudioTranscription() {
  return useMutation({
    mutationFn: transcribeStudioVideo,
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  });
}
