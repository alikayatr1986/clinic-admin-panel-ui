import { useQuery } from '@tanstack/react-query';
import { listProductionStudioAIProviders, listProductionStudioTranscriptionProviders } from '../services/studio-ai-providers.service';
import { listStudioAIProviders } from '../services/experimental-subtitles.service';

const studioAIProviderKeys = { list: (production: boolean) => ['watermark-studio', 'ai-providers', production] as const };
const studioTranscriptionProviderKey = ['watermark-studio', 'transcription-providers'] as const;

export function useStudioAIProviders(enabled: boolean, production = false) {
  return useQuery({
    queryKey: studioAIProviderKeys.list(production),
    queryFn: ({ signal }) => (production ? listProductionStudioAIProviders : listStudioAIProviders)(signal),
    enabled,
    staleTime: 0,
    retry: false,
  });
}

export function useStudioTranscriptionProviders(enabled: boolean) {
  return useQuery({
    queryKey: studioTranscriptionProviderKey,
    queryFn: ({ signal }) => listProductionStudioTranscriptionProviders(signal),
    enabled,
    staleTime: 0,
    retry: false,
  });
}
