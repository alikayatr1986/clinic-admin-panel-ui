import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { ApiError } from '@/lib/api';
import { fieldErrors } from '@/lib/form-errors';
import { getSessionGeneration } from '@/lib/session-generation';
import { applyAIProviderAction, discoverAIProviderModels, listAIProviders, saveAIProviderDraft } from '../services/ai-provider-settings.service';
import type { AIProviderDraftInput, AIProviderSaveRequest, AIProviderSetting } from '../types/ai-provider-settings.types';

const aiProviderKeys = { list: () => ['settings', 'ai-providers'] as const };
const draftFields = ['preset', 'name', 'base_url', 'model', 'no_key', 'credential'] as const;

export function useAIProviderSettings(enabled: boolean, suspended?: boolean) {
  const client = useQueryClient();
  const queryKey = aiProviderKeys.list();
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => listAIProviders(signal),
    enabled,
    refetchInterval: query => enabled && query.state.data?.data.some(
      provider => provider.verification_state === 'pending',
    ) ? 2000 : false,
    retry: false,
  });
  useEffect(() => {
    if (suspended) void client.cancelQueries({ queryKey: aiProviderKeys.list() });
  }, [client, suspended]);

  const updateList = async (saved: AIProviderSetting | null, id: string, generation: number | undefined) => {
    if (generation !== getSessionGeneration()) return;
    await client.cancelQueries({ queryKey });
    if (generation !== getSessionGeneration()) return;
    client.setQueryData<{ data: AIProviderSetting[] }>(queryKey, current => {
      const list = current?.data ?? [];
      if (!saved) return { data: list.filter(item => item.id !== id) };
      if (!list.some(item => item.id === id)) return { data: [...list, saved] };
      return { data: list.map(item => item.id === id ? saved : item) };
    });
    void client.invalidateQueries({ queryKey });
  };

  const secret = useRef<string | undefined>(undefined);
  const saving = useRef(false);
  const saveMutation = useMutation({
    networkMode: 'always',
    retry: false,
    onMutate: getSessionGeneration,
    mutationFn: async ({ input, provider }: AIProviderSaveRequest) => {
      // Mutation variables are cached. Consume the one-shot credential before starting transport.
      const credential = secret.current;
      secret.current = undefined;
      try {
        const { data } = await saveAIProviderDraft(credential ? { ...input, credential } : input, provider);
        return data;
      } catch (error) {
        if (!(error instanceof ApiError)) throw new Error('Unable to save draft.');
        const reported = fieldErrors(error);
        const fields = Object.fromEntries(
          draftFields.filter(key => reported[key === 'preset' ? 'protocol' : key]).map(key => [key, 'Check this value.']),
        );
        throw new ApiError(error.status, 'PROVIDER_SAVE_FAILED', 'Unable to save draft.', fields);
      }
    },
    onSuccess: (saved, _request, generation) => updateList(saved, saved.id, generation),
  });

  async function saveDraft({ credential, ...input }: AIProviderDraftInput, provider: AIProviderSaveRequest['provider']) {
    if (saving.current) throw new Error('A provider save is already in progress.');
    saving.current = true;
    secret.current = credential;
    try {
      await saveMutation.mutateAsync({ input, provider });
    } finally {
      secret.current = undefined;
      saving.current = false;
    }
  }

  const actionMutation = useMutation({
    networkMode: 'always',
    mutationFn: applyAIProviderAction,
    onMutate: getSessionGeneration,
    onSuccess: (saved, { provider }, generation) => updateList(saved, provider.id, generation),
    retry: false,
  });

  return { query, saveDraft, actionMutation };
}

export function useAIProviderModels() {
  return useMutation({ mutationFn: discoverAIProviderModels, networkMode: 'always', retry: false });
}
