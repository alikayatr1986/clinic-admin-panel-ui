import type {
  AIProviderAction,
  AIProviderDraftFields,
  AIProviderDraftInput,
  AIProviderPreset,
  AIProviderProtocol,
  AIProviderSetting,
} from '../types/ai-provider-settings.types';

export const AI_PROVIDER_PRESETS = {
  openai: { label: 'OpenAI', protocol: 'openai_compatible', url: 'https://api.openai.com/v1' },
  freemodel: { label: 'FreeModel', protocol: 'openai_compatible', url: 'https://freemodel.in/v1' },
  anthropic: { label: 'Anthropic Claude', protocol: 'anthropic_messages', url: 'https://api.anthropic.com/v1' },
  gemini: { label: 'Google Gemini', protocol: 'gemini_generate_content', url: 'https://generativelanguage.googleapis.com/v1beta' },
  deepgram: { label: 'Deepgram Speech-to-Text', protocol: 'deepgram_speech_to_text', url: 'https://api.deepgram.com/v1' },
  custom: { label: 'Custom OpenAI-compatible', protocol: 'openai_compatible', url: '' },
} satisfies Record<AIProviderPreset, { label: string; protocol: AIProviderProtocol; url: string }>;

export const AI_PROVIDER_PROTOCOL_LABELS = {
  openai_compatible: 'OpenAI-compatible Chat Completions',
  anthropic_messages: 'Anthropic Messages',
  gemini_generate_content: 'Gemini GenerateContent',
  deepgram_speech_to_text: 'Deepgram Speech-to-Text',
} satisfies Record<AIProviderProtocol, string>;

export const AI_PROVIDER_ACTIONS = {
  test: {
    label: 'Test connection',
    description: 'Run the provider-specific connection check. Chat models receive one synthetic Turkish cue; speech providers receive an authentication check only. Provider usage charges may apply.',
    success: 'Connection test finished.',
  },
  activate: {
    label: 'Activate verified revision',
    description: 'Make this verified draft the active revision for future use.',
    success: 'Verified revision activated.',
  },
  'clear-credential': {
    label: 'Clear credential',
    description: 'This removes the saved credential and revokes any active revision.',
    success: 'Credential cleared.',
  },
  disable: {
    label: 'Disable',
    description: 'This disables the connection and makes any active revision unavailable for new work.',
    success: 'Provider disabled.',
  },
  delete: {
    label: 'Delete',
    description: 'This permanently deletes the connection, its draft, and any active revision.',
    success: 'Provider deleted.',
  },
};

export function parseAIProviderURL(baseUrl: string): URL | undefined {
  try {
    return new URL(baseUrl);
  } catch {
    return undefined;
  }
}

export function aiProviderOrigin(baseUrl: string): string | undefined {
  const url = parseAIProviderURL(baseUrl);
  return url?.origin.replace(/\.(?=:\d+$|$)/, '');
}

export function trimAIProviderMetadata(value: string): string {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
}

export function aiProviderActiveRevisionLabel(provider: AIProviderSetting): string {
  if (provider.active_revision === null) return 'No active revision';
  return `Active revision ${provider.active_revision}${provider.disabled ? ' (unavailable)' : ''}`;
}

export function aiProviderDestinationChanged(fields: AIProviderDraftFields, provider: AIProviderSetting): boolean {
  return AI_PROVIDER_PRESETS[fields.preset].protocol !== provider.protocol
    || aiProviderOrigin(fields.base_url) !== aiProviderOrigin(provider.base_url);
}

export function aiProviderDraftDefaults(provider: AIProviderSetting | null): AIProviderDraftFields {
  const preset = provider?.protocol === 'anthropic_messages' ? 'anthropic'
    : provider?.protocol === 'gemini_generate_content' ? 'gemini'
    : provider?.protocol === 'deepgram_speech_to_text' ? 'deepgram'
    : provider && aiProviderOrigin(provider.base_url) === aiProviderOrigin(AI_PROVIDER_PRESETS.freemodel.url) ? 'freemodel'
    : provider && aiProviderOrigin(provider.base_url) !== aiProviderOrigin(AI_PROVIDER_PRESETS.openai.url) ? 'custom'
    : 'openai';
  return {
    preset,
    name: provider?.name ?? '',
    base_url: provider?.base_url ?? AI_PROVIDER_PRESETS[preset].url,
    model: provider?.model ?? '',
    no_key: provider?.no_key ?? false,
    credential: '',
  };
}

export function aiProviderDraftInput(fields: AIProviderDraftFields, provider: AIProviderSetting | null): AIProviderDraftInput {
  const input: AIProviderDraftInput = {
    name: fields.name,
    base_url: fields.base_url,
    model: fields.model,
    protocol: AI_PROVIDER_PRESETS[fields.preset].protocol,
  };
  if (fields.credential) input.credential = fields.credential;
  if (fields.no_key !== (provider?.no_key ?? false) || fields.no_key && provider && aiProviderDestinationChanged(fields, provider)) {
    input.no_key = fields.no_key;
  }
  return input;
}

export function aiProviderVerificationMessage(code: string | null | undefined): string {
  switch (code?.toLowerCase().replace(/^ai_provider_/, '')) {
    case 'destination_blocked': return 'The server blocked the provider destination. Check the approved HTTPS origin.';
    case 'unauthorized': return 'The provider rejected its credential. Update the saved credential and retry.';
    case 'model_unavailable': return 'The provider could not use this model. Check the exact model ID.';
    case 'rate_limited': return 'The provider rate limited this request. Wait before retrying.';
    case 'timeout': return 'The provider timed out. Try again.';
    case 'canceled': return 'The provider request was canceled.';
    case 'incompatible_response': return 'The model returned an incompatible subtitle response. Try another model.';
    case 'catalog_unavailable': return 'This provider’s model catalog is unavailable. Enter the exact model ID manually.';
    case 'provider_unavailable': return 'The provider is unavailable. Check your connection and try again.';
    case 'not_verified': return 'Test this draft successfully before activating it.';
    case 'busy': return 'Another provider request is running. Try again shortly.';
    case 'credential_missing': return 'Save a provider credential before trying again.';
    case 'unsupported_protocol': return 'Verification for this protocol is unavailable.';
    case 'no_speech': return 'No Turkish speech was found in the video.';
    case 'disabled': return 'This connection is disabled.';
    default: return 'The provider request failed. Check the saved settings and try again.';
  }
}

export function canRequestAIProvider(provider: AIProviderSetting): boolean {
  return !provider.disabled && (provider.credential_configured ||
    provider.protocol === 'openai_compatible' && provider.no_key);
}

export function aiProviderReportedUsage(usage: AIProviderSetting['verification_usage']): string {
  const counts = [
    ['Input', usage?.input_tokens],
    ['Output', usage?.output_tokens],
    ['Total', usage?.total_tokens],
  ].flatMap(([label, count]) => typeof count === 'number' ? [`${label} ${count}`] : []);
  return counts.length ? ` Provider-reported tokens. ${counts.join(' · ')}.` : '';
}

export function aiProviderActions(provider: AIProviderSetting): AIProviderAction[] {
  const available: AIProviderAction[] = [];
  if (canRequestAIProvider(provider)) {
    available.push('test');
    if (provider.verification_state === 'verified' && provider.active_revision !== provider.revision) available.push('activate');
  }
  return [...available, 'clear-credential', 'disable', 'delete'];
}
