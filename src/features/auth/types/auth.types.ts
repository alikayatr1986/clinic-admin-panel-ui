export interface AdminSession {
  username: string;
  role: 'admin' | 'staff';
  expires_at: string;
  studio_ai_enabled?: boolean;
  studio_ai_translation_enabled?: boolean;
  studio_ai_transcription_enabled?: boolean;
  ai_provider_settings_enabled?: boolean;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export type LoginPageProps = { onLogin: (username: string, password: string) => Promise<void> };
export type { AdminShellProps } from '../../../types/layout.types';
