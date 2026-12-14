import { z } from 'zod';
import type { AIProviderSetting } from '../types/ai-provider-settings.types';
import { AI_PROVIDER_PRESETS, aiProviderDestinationChanged, aiProviderOrigin, parseAIProviderURL, trimAIProviderMetadata } from '../utils/ai-provider-settings.utils';

export function aiProviderDraftSchema(provider: AIProviderSetting | null) {
  return z.object({
    preset: z.enum(['openai', 'freemodel', 'anthropic', 'gemini', 'deepgram', 'custom']),
    name: z.string().min(1, 'Enter a display name.').refine(
      value => trimAIProviderMetadata(value) && Array.from(value).length <= 160 && !/\p{Cc}/u.test(value),
      'Enter a display name of up to 160 characters without control characters.',
    ).transform(trimAIProviderMetadata),
    base_url: z.string(),
    model: z.string().min(1, 'Enter a model ID.').refine(
      value => trimAIProviderMetadata(value) && Array.from(value).length <= 256 && !/\p{Cc}/u.test(value),
      'Enter a model ID of up to 256 characters without control characters.',
    ).transform(trimAIProviderMetadata),
    no_key: z.boolean(),
    credential: z.string().refine(
      value => Array.from(value).length <= 4096 && !/[\p{White_Space}\p{Cc}\uFFFD]/u.test(value),
      'Enter a credential of up to 4096 characters without spaces or control characters.',
    ),
  }).superRefine((fields, ctx) => {
    const baseUrl = fields.base_url;
    const url = parseAIProviderURL(baseUrl);
    const validUrl = url?.protocol === 'https:'
      && /^https:\/\/[^/\s]+(?:\/v1(?:beta)?\/?|\/)?$/i.test(baseUrl)
      && !/[?#\\@%]/.test(baseUrl)
      && Array.from(baseUrl).length <= 512;
    const allowedPaths = fields.preset === 'gemini'
      ? ['/', '/v1', '/v1/', '/v1beta', '/v1beta/']
      : ['/', '/v1', '/v1/'];
    if (!validUrl || !url || !allowedPaths.includes(url.pathname)) {
      ctx.addIssue({ code: 'custom', path: ['base_url'], message: 'Enter an HTTPS API base URL with a supported base path and no embedded credentials, query, or fragment.' });
    } else if (fields.preset !== 'custom' && aiProviderOrigin(baseUrl) !== aiProviderOrigin(AI_PROVIDER_PRESETS[fields.preset].url)) {
      ctx.addIssue({ code: 'custom', path: ['base_url'], message: 'Use the official origin for this preset or select the custom preset.' });
    }
    if (fields.no_key) {
      if (fields.preset !== 'custom' || [AI_PROVIDER_PRESETS.openai.url, AI_PROVIDER_PRESETS.freemodel.url]
        .some(url => aiProviderOrigin(baseUrl) === aiProviderOrigin(url))) {
        ctx.addIssue({ code: 'custom', path: ['no_key'], message: 'Keyless mode requires an approved custom HTTPS origin.' });
      }
      if (fields.credential) {
        ctx.addIssue({ code: 'custom', path: ['credential'], message: 'Remove the entered credential to use keyless mode.' });
      }
    } else if (!fields.credential && (!provider || provider.no_key || aiProviderDestinationChanged(fields, provider))) {
      ctx.addIssue({ code: 'custom', path: ['credential'], message: fields.preset === 'custom'
        ? 'Enter a new credential or select keyless mode for an approved custom HTTPS origin.'
        : 'Enter a new credential for this provider.' });
    }
  });
}
