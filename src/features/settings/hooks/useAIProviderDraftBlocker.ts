import { useEffect } from 'react';
import type { AIProviderSettingsProps } from '../types/ai-provider-settings.types';

export function useAIProviderDraftBlocker(blocked: boolean, registerBlocker: AIProviderSettingsProps['registerBlocker']) {
  useEffect(() => {
    if (!blocked) return;
    registerBlocker?.(() => window.confirm('Leave Settings with unsaved provider changes or a save in progress?'));
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      registerBlocker?.(null);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [blocked, registerBlocker]);
}
