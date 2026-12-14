export type AIProviderPreset = 'openai' | 'freemodel' | 'anthropic' | 'gemini' | 'deepgram' | 'custom';
export type AIProviderProtocol = 'openai_compatible' | 'anthropic_messages' | 'gemini_generate_content' | 'deepgram_speech_to_text';

export interface AIProviderDraftInput {
  name: string;
  protocol: AIProviderProtocol;
  base_url: string;
  model: string;
  no_key?: boolean;
  credential?: string;
}

export interface AIProviderRevision {
  id: string;
  revision: number;
}

export interface AIProviderVerificationUsage {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
}

export interface AIProviderSetting extends Omit<AIProviderDraftInput, 'credential' | 'no_key'>, AIProviderRevision {
  no_key: boolean;
  credential_configured: boolean;
  active_revision: number | null;
  disabled: boolean;
  verification_state?: 'unverified' | 'pending' | 'verified' | 'failed' | 'stale' | 'unavailable';
  verification_code?: string | null;
  verification_usage?: AIProviderVerificationUsage;
}

export interface AIProviderDraftFields {
  preset: AIProviderPreset;
  name: string;
  base_url: string;
  model: string;
  no_key: boolean;
  credential: string;
}

export type AIProviderField = keyof AIProviderDraftFields;
export type AIProviderAction = 'disable' | 'clear-credential' | 'delete' | 'test' | 'activate';

export interface AIProviderActionRequest {
  action: AIProviderAction;
  provider: AIProviderRevision;
}

export interface AIProviderConfirmation {
  action: AIProviderAction;
  provider: AIProviderSetting;
}

export interface AIProviderSettingsProps {
  active: boolean;
  suspended?: boolean;
  onExpired?: () => void;
  registerBlocker?: (blocker: (() => boolean) | null) => void;
}

export interface AIProviderSaveRequest {
  input: Omit<AIProviderDraftInput, 'credential'>;
  provider: AIProviderRevision | null;
}

export interface AIProviderDraftFormProps extends AIProviderSettingsProps {
  canSave: boolean;
  provider: AIProviderSetting | null;
  onSave: (input: AIProviderDraftInput, provider: AIProviderRevision | null) => Promise<void>;
  onReload: () => Promise<AIProviderSetting | undefined>;
  onClose: () => void;
}

export interface AIProviderModelDiscoveryProps {
  provider: AIProviderRevision;
  onSelect: (model: string) => void;
  onExpired?: () => void;
}
