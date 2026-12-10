import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { useAIProviderModels } from '../../hooks/useAIProviderSettings';
import type { AIProviderModelDiscoveryProps } from '../../types/ai-provider-settings.types';
import { aiProviderVerificationMessage } from '../../utils/ai-provider-settings.utils';

export function AIProviderModelDiscovery({ provider, onSelect, onExpired }: AIProviderModelDiscoveryProps) {
  const discovery = useAIProviderModels();
  const id = useId();
  const load = async () => {
    try {
      await discovery.mutateAsync({ id: provider.id, revision: provider.revision });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onExpired?.();
    }
  };
  const error = discovery.error;
  const models = discovery.data ?? [];

  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={discovery.isPending} onClick={() => void load()}>
        {discovery.isPending ? 'Loading models…' : 'Discover models'}
      </Button>
      {discovery.isPending && <p role="status" className="text-sm">Loading the saved provider’s model catalog…</p>}
      {error && <p role="alert" className="text-sm text-destructive">
        {error instanceof ApiError && error.status === 409 && !error.code.startsWith('AI_PROVIDER_')
          ? 'The saved provider changed. Reopen the latest draft to discover its models.'
          : aiProviderVerificationMessage(error instanceof ApiError ? error.code : undefined)}
        {' '}You can enter a model ID manually.
      </p>}
      {discovery.isSuccess && models.length === 0 && <p role="status" className="text-sm">No models were listed. Enter the model ID manually.</p>}
      {models.length > 0 && <div className="space-y-1">
        <Label htmlFor={id}>Discovered models</Label>
        <select id={id} value="" onChange={event => onSelect(event.target.value)}
          className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
          <option value="" disabled>Choose a model</option>
          {models.map(model => <option key={model} value={model}>{model}</option>)}
        </select>
      </div>}
    </div>
  );
}
