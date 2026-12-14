import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useStudioAIProviders, useStudioTranscriptionProviders } from '../../hooks/useStudioAIProviders';
import type { ProductionSubtitleCatalogProps, ProductionSubtitleDraft } from '../../types/production-subtitles.types';
import { ProductionSubtitleWorkflow } from './ProductionSubtitleWorkflow';

const emptyDraft: ProductionSubtitleDraft = { source: null, review: [] };

export function ProductionSubtitleCatalog({ workflow, items, suspended = false, unavailableReason, onExpired }: ProductionSubtitleCatalogProps) {
  const [drafts, setDrafts] = useState<Record<string, ProductionSubtitleDraft>>({});
  const catalog = useStudioAIProviders(!suspended, true);
  const transcriptionCatalog = useStudioTranscriptionProviders(!suspended && workflow?.transcriptionEnabled === true);
  const providers = catalog.isError ? [] : catalog.data?.data ?? [];
  const transcriptionProviders = transcriptionCatalog.isError ? [] : transcriptionCatalog.data?.data ?? [];
  const refresh = () => { void catalog.refetch(); };

  useEffect(() => {
    if (!suspended && !catalog.isFetching && catalog.error instanceof ApiError && catalog.error.status === 401) onExpired?.();
  }, [catalog.error, catalog.isFetching, onExpired, suspended]);

  useEffect(() => {
    if (!items) return;
    const ids = new Set(items.map((item) => item.id));
    setDrafts((current) => {
      if (Object.keys(current).every((id) => ids.has(id))) return current;
      return Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id)));
    });
  }, [items]);

  return (
    <section aria-labelledby="production-subtitles-heading" className="space-y-2 rounded-xl border p-4 text-sm">
      <h2 id="production-subtitles-heading" className="font-semibold">Auto subtitles</h2>
      {catalog.isPending ? (
        <p role="status">Loading saved models…</p>
      ) : catalog.isError ? (
        <div className="space-y-2">
          <p role="status">Saved models are unavailable. You can still import SRT subtitles.</p>
          <Button type="button" variant="outline" size="sm" disabled={catalog.isFetching || suspended} onClick={refresh}>
            Retry saved models
          </Button>
        </div>
      ) : providers.length === 0 ? (
        <p>Test and activate an approved connection in Settings → AI Providers to make a model available here.</p>
      ) : !workflow && (
        <ul className="space-y-2">
          {providers.map((provider) => (
            <li key={provider.id} className="break-all">
              <strong>{provider.name}</strong>
              <div>{provider.model}</div>
              <div dir="ltr" className="text-muted-foreground">{provider.base_url}</div>
            </li>
          ))}
        </ul>
      )}
      {unavailableReason && <p>{unavailableReason} Manual SRT is available.</p>}
      {workflow && (
        <ProductionSubtitleWorkflow
          key={workflow.video.id}
          {...workflow}
          providers={providers}
          checkingProviders={catalog.isFetching}
          transcriptionProviders={transcriptionProviders}
          checkingTranscriptionProviders={transcriptionCatalog.isFetching}
          suspended={suspended}
          refreshProviders={refresh}
          onExpired={onExpired}
          draft={drafts[workflow.video.id] ?? emptyDraft}
          updateDraft={(update) => {
            const id = workflow.video.id;
            setDrafts((current) => ({ ...current, [id]: update(current[id] ?? emptyDraft) }));
          }}
        />
      )}
    </section>
  );
}
