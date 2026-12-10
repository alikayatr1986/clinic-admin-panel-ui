import { useQuery } from '@tanstack/react-query';
import { listStudioAIProviders } from '../services/experimental-subtitles.service';

const studioAIProviderKeys = { list: () => ['watermark-studio', 'ai-providers'] as const };

export function useStudioAIProviders(enabled: boolean) {
  return useQuery({
    queryKey: studioAIProviderKeys.list(),
    queryFn: ({ signal }) => listStudioAIProviders(signal),
    enabled,
    staleTime: 0,
    retry: false,
  });
}
