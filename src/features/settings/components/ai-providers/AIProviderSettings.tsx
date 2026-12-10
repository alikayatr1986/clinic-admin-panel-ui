import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ApiError } from '@/lib/api';
import { useAIProviderSettings } from '../../hooks/useAIProviderSettings';
import type { AIProviderConfirmation, AIProviderSetting, AIProviderSettingsProps } from '../../types/ai-provider-settings.types';
import { AI_PROVIDER_ACTIONS, AI_PROVIDER_PROTOCOL_LABELS, aiProviderActions, aiProviderReportedUsage, aiProviderActiveRevisionLabel, aiProviderVerificationMessage, parseAIProviderURL } from '../../utils/ai-provider-settings.utils';
import { AIProviderDraftForm } from './AIProviderDraftForm';

export function AIProviderSettings({ active, suspended, onExpired, registerBlocker }: AIProviderSettingsProps) {
  const interactive = active && !suspended;
  const { query, saveDraft, actionMutation } = useAIProviderSettings(interactive, suspended);
  const [editor, setEditor] = useState<AIProviderSetting | 'create' | null>(null);
  const [confirmation, setConfirmation] = useState<AIProviderConfirmation | null>(null);
  const [message, setMessage] = useState('');
  const [reloading, setReloading] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const actionPending = useRef(false);
  const handledExpiry = useRef<Error | null>(null);
  const wasSuspended = useRef(false);
  const listStatus = query.error instanceof ApiError ? query.error.status : undefined;
  const denied = listStatus === 401 || listStatus === 403;
  const inaccessible = denied || listStatus === 404;
  const refetch = query.refetch;
  const resetAction = actionMutation.reset;

  useEffect(() => {
    if ((interactive || suspended) && listStatus === 401 && handledExpiry.current !== query.error) {
      handledExpiry.current = query.error;
      if (interactive) onExpired?.();
    }
  }, [interactive, listStatus, onExpired, query.error, suspended]);

  useEffect(() => {
    if (suspended) {
      wasSuspended.current = true;
      setConfirmation(null);
      resetAction();
    } else if (interactive && wasSuspended.current) {
      wasSuspended.current = false;
      if (listStatus === 401) void refetch({ cancelRefetch: false });
    }
  }, [interactive, listStatus, refetch, resetAction, suspended]);

  const providers = query.data?.data ?? [];
  const action = confirmation && AI_PROVIDER_ACTIONS[confirmation.action];
  const actionStatus = actionMutation.error instanceof ApiError ? actionMutation.error.status : undefined;
  const actionCode = actionMutation.error instanceof ApiError ? actionMutation.error.code : '';
  const actionOutdated = actionStatus === 404 || (actionStatus === 409 && actionCode !== 'AI_PROVIDER_BUSY');
  const busy = actionMutation.isPending || reloading;

  const closeEditor = () => {
    setEditor(null);
    requestAnimationFrame(() => (trigger.current?.isConnected ? trigger.current : addButton.current)?.focus());
  };

  const closeConfirmation = () => {
    setConfirmation(null);
    actionMutation.reset();
  };

  const reloadProviders = async () => {
    if (!interactive || actionPending.current || reloading) return;
    setReloading(true);
    try {
      await query.refetch({ throwOnError: true });
      closeConfirmation();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        closeConfirmation();
      } else {
        setMessage('Could not reload AI providers. Try again.');
      }
    } finally {
      setReloading(false);
    }
  };

  const confirmAction = async () => {
    if (!interactive || !confirmation || !action || actionPending.current || actionOutdated) return;
    actionPending.current = true;
    try {
      setMessage('');
      const { id, revision } = confirmation.provider;
      const result = await actionMutation.mutateAsync({ action: confirmation.action, provider: { id, revision } });
      setMessage(confirmation.action === 'test' ? (result?.verification_state === 'verified' ? `Connection verified.${aiProviderReportedUsage(result.verification_usage)}` : 'Connection test finished. See the verification result.') : action.success);
      closeConfirmation();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        closeConfirmation();
        onExpired?.();
      }
    } finally {
      actionPending.current = false;
    }
  };

  return (
    <div className="space-y-4" hidden={suspended}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-foreground">AI Providers</h2>
          <p className="text-sm text-muted-foreground">Manage provider connection drafts for local development.</p>
        </div>
        {query.data && !inaccessible && <Button type="button" ref={addButton} disabled={!interactive || Boolean(editor)} onClick={event => {
          trigger.current = event.currentTarget;
          setMessage('');
          setEditor('create');
        }}>Add provider</Button>}
      </div>
      {query.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading AI providers…</p>}
      {query.isPending && query.fetchStatus === 'paused' && <p role="status" className="text-sm text-muted-foreground">
        Waiting for a network connection to load AI providers…
      </p>}
      {query.isError && <div role="alert" className="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        {listStatus === 404 ? <>
          <p>AI provider settings are unavailable on this server.</p>
          {editor && <Button type="button" variant="outline" disabled={!interactive || query.isFetching} onClick={() => void refetch()}>Retry</Button>}
        </>
          : listStatus === 401 || listStatus === 403 ? <p>Access denied. AI provider settings require an administrator session.</p>
            : <>
              <p>Could not load AI providers.</p>
              <Button type="button" variant="outline" disabled={!interactive || query.isFetching} onClick={() => void refetch()}>Retry</Button>
            </>}
      </div>}
      <div hidden={denied}>
        {editor && <AIProviderDraftForm
          provider={editor === 'create' ? null : editor}
          active={interactive && !denied}
          suspended={suspended}
          canSave={interactive && !inaccessible}
          onSave={async (input, provider) => {
            await saveDraft(input, provider);
            setMessage('Draft saved.');
          }}
          onClose={closeEditor}
          onReload={async () => {
            const { data } = await query.refetch({ throwOnError: true });
            return editor === 'create' ? undefined : data?.data.find(item => item.id === editor.id);
          }}
          onExpired={onExpired}
          registerBlocker={registerBlocker}
        />}
      </div>
      <div className="space-y-4" hidden={inaccessible}>
        {!confirmation && message && <p role="status" className="text-sm text-foreground">{message}</p>}
        {query.data && providers.length === 0 && !editor && <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
          No AI providers saved yet.
        </p>}
        {providers.length > 0 && <ul className="grid gap-3">
          {providers.map(provider => (
            <li key={provider.id} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4">
              <h3 className="break-words font-semibold text-foreground">{provider.name}</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Protocol</dt>
                  <dd className="break-words">{AI_PROVIDER_PROTOCOL_LABELS[provider.protocol]}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Endpoint host</dt>
                  <dd className="break-all" dir="ltr">{parseAIProviderURL(provider.base_url)?.host ?? 'Unavailable'}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Model ID</dt>
                  <dd className="break-all" dir="ltr">{provider.model}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Draft credential</dt>
                  <dd>{provider.no_key ? 'Keyless' : provider.credential_configured ? 'Configured' : 'Missing'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Connection</dt>
                  <dd>{provider.disabled ? 'Disabled' : 'Enabled'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Draft</dt>
                  <dd>Revision {provider.revision}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Active</dt>
                  <dd>{aiProviderActiveRevisionLabel(provider)}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Verification</dt>
                  <dd aria-live="polite">{actionMutation.isPending && confirmation?.action === 'test' && confirmation.provider.id === provider.id
                    ? 'Testing…' : provider.verification_state ?? (!provider.disabled ? 'unverified' : 'unavailable')}</dd>
                </div>
              </dl>
              {provider.verification_state === 'failed' && <p className="text-sm text-destructive">{aiProviderVerificationMessage(provider.verification_code)}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" aria-label={`Edit draft for ${provider.name}`} disabled={!interactive || Boolean(editor)} onClick={event => {
                  trigger.current = event.currentTarget;
                  setMessage('');
                  setEditor(provider);
                }}>Edit draft</Button>
                {aiProviderActions(provider).map(item => (
                  <Button
                    key={item}
                    type="button"
                    variant={item === 'delete' ? 'destructive' : 'outline'}
                    aria-label={`${AI_PROVIDER_ACTIONS[item].label} for ${provider.name}`}
                    disabled={!interactive || Boolean(editor) || item === 'test' && provider.verification_state === 'pending'
                      || item === 'disable' && provider.disabled
                      || item === 'clear-credential' && !provider.credential_configured && provider.active_revision === null}
                    onClick={event => {
                      trigger.current = event.currentTarget;
                      setMessage('');
                      setConfirmation({ action: item, provider });
                    }}
                  >{AI_PROVIDER_ACTIONS[item].label}</Button>
                ))}
              </div>
            </li>
          ))}
        </ul>}
      </div>
      <Dialog open={interactive && !inaccessible && Boolean(confirmation)} onOpenChange={open => {
        if (!open && !busy) closeConfirmation();
      }}>
        {confirmation && action && <DialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          const originalButton = trigger.current;
          (originalButton?.isConnected && !originalButton.disabled ? originalButton : addButton.current)?.focus();
        }}>
          <DialogTitle>{action.label}?</DialogTitle>
          <DialogDescription>
            <span className="break-words">{confirmation.provider.name}</span> · Revision {confirmation.provider.revision}. {action.description}
            {confirmation.action === 'test' && <>
              <span className="block break-words">Destination {parseAIProviderURL(confirmation.provider.base_url)?.host}</span>
              <span className="block break-words">Model {confirmation.provider.model}</span>
            </>}
          </DialogDescription>
          {actionMutation.isError && <p role="alert" className="text-sm text-destructive">
            {actionMutation.error instanceof ApiError && actionMutation.error.code.startsWith('AI_PROVIDER_') ? aiProviderVerificationMessage(actionMutation.error.code)
              : actionStatus === 404 ? 'Provider settings may be unavailable or this connection may have been removed. Reload the list before trying again.'
              : actionOutdated ? 'The saved connection changed or was removed. Reload the list and review the provider before trying again.'
              : actionStatus === 403 ? 'Access denied. Your session may have expired.'
                : 'Could not update the provider. Try again.'}
          </p>}
          {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={closeConfirmation}>Cancel</Button>
            {actionOutdated ? <Button type="button" disabled={busy} onClick={() => void reloadProviders()}>
              {reloading ? 'Reloading…' : 'Reload providers'}
            </Button> : <Button type="button" variant={confirmation.action === 'test' || confirmation.action === 'activate' ? 'default' : 'destructive'} disabled={busy} onClick={() => void confirmAction()}>
              {busy ? (confirmation.action === 'test' ? 'Testing…' : 'Working…') : action.label}
            </Button>}
          </div>
        </DialogContent>}
      </Dialog>
    </div>
  );
}
