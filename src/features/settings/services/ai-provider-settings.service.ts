import { adminBinaryRequest, adminRequest } from '@/lib/api';
import type {
  AIProviderActionRequest,
  AIProviderDraftInput,
  AIProviderRevision,
  AIProviderSetting,
} from '../types/ai-provider-settings.types';

const providersPath = '/admin/api/settings/ai-providers';

function reviewedRevision(provider: AIProviderRevision) {
  return { 'X-Expected-Revision': String(provider.revision) };
}

export function listAIProviders(signal: AbortSignal) {
  return adminRequest<{ data: AIProviderSetting[] }>(providersPath, { signal });
}

export function saveAIProviderDraft(input: AIProviderDraftInput, provider: AIProviderRevision | null) {
  const path = provider ? `${providersPath}/${encodeURIComponent(provider.id)}` as const : providersPath;
  return adminRequest<{ data: AIProviderSetting }>(path, {
    method: provider ? 'PUT' : 'POST',
    headers: provider ? reviewedRevision(provider) : undefined,
    body: JSON.stringify(input),
  });
}

export async function applyAIProviderAction({ action, provider }: AIProviderActionRequest) {
  const path = `${providersPath}/${encodeURIComponent(provider.id)}` as const;
  const headers = reviewedRevision(provider);
  if (action === 'delete') {
    await adminBinaryRequest(path, { method: 'DELETE', headers });
    return null;
  }
  const response = await adminRequest<{ data: AIProviderSetting }>(`${path}/${action}`, { method: 'POST', headers });
  return response.data;
}

export async function discoverAIProviderModels(provider: AIProviderRevision) {
  const path = `${providersPath}/${encodeURIComponent(provider.id)}/models` as const;
  const response = await adminRequest<{ data: string[] }>(path, { method: 'POST', headers: reviewedRevision(provider) });
  return response.data;
}
