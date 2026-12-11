export interface AdminSession {
  username: string;
  role: 'admin' | 'staff';
  expires_at: string;
  ai_provider_settings_enabled?: boolean;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export type LoginPageProps = { onLogin: (username: string, password: string) => Promise<void> };
export type { AdminShellProps } from '../../../types/layout.types';
