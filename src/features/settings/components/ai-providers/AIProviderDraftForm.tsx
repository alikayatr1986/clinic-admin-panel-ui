import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api';
import { fieldErrors } from '@/lib/form-errors';
import { useAIProviderDraftBlocker } from '../../hooks/useAIProviderDraftBlocker';
import { AIProviderModelDiscovery } from './AIProviderModelDiscovery';
import { aiProviderDraftSchema } from '../../schemas/ai-provider-settings.schema';
import type { AIProviderDraftFields, AIProviderDraftFormProps, AIProviderField, AIProviderPreset } from '../../types/ai-provider-settings.types';
import {
  AI_PROVIDER_PRESETS,
  aiProviderActiveRevisionLabel,
  aiProviderDestinationChanged,
  aiProviderDraftDefaults,
  aiProviderDraftInput,
  aiProviderOrigin,
  canRequestAIProvider,
} from '../../utils/ai-provider-settings.utils';

export function AIProviderDraftForm({ provider, onSave, onReload, onClose, onExpired, active, suspended, canSave, registerBlocker }: AIProviderDraftFormProps) {
  const [reviewed, setReviewed] = useState(provider);
  const [conflict, setConflict] = useState(false);
  const [message, setMessage] = useState('');
  const [reloading, setReloading] = useState(false);
  const [confirmation, setConfirmation] = useState<'discard' | 'keyless' | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const confirmationTrigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  const {
    register, reset, resetField, setValue, getValues, setError, setFocus, handleSubmit, control,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<AIProviderDraftFields>({
    defaultValues: aiProviderDraftDefaults(provider),
    resolver: zodResolver(aiProviderDraftSchema(reviewed)),
  });
  const [preset, baseUrl, noKey] = useWatch({ control, name: ['preset', 'base_url', 'no_key'] });
  const destinationChanged = reviewed && (baseUrl || preset !== aiProviderDraftDefaults(reviewed).preset)
    && aiProviderDestinationChanged(getValues(), reviewed);
  const willClearDraftCredential = noKey && reviewed?.credential_configured;

  useAIProviderDraftBlocker(!suspended && (isDirty || isSubmitting), registerBlocker);
  useEffect(() => setFocus('name'), [setFocus]);
  useEffect(() => {
    if (suspended) {
      resetField('credential');
      setConfirmation(null);
    }
  }, [resetField, suspended]);

  const save = async (fields: AIProviderDraftFields) => {
    if (conflict || !canSave) return;
    setMessage('');
    try {
      await onSave(aiProviderDraftInput(fields, reviewed), reviewed && { id: reviewed.id, revision: reviewed.revision });
      reset();
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          resetField('credential');
          onExpired?.();
          return;
        }
        if (error.status === 409 || error.status === 404 && reviewed) {
          setConflict(true);
          return;
        }
        const mapped = fieldErrors(error);
        for (const field of Object.keys(fields) as AIProviderField[]) {
          if (mapped[field]) setError(field, { message: mapped[field] });
        }
        if (error.status === 400) {
          setMessage('The server rejected this draft. Check the provider, approved API base URL, model ID, and credential.');
          return;
        }
        if (error.status === 403) {
          setMessage('Access denied. Your session may have expired.');
          return;
        }
        if (error.status === 404) {
          setMessage('AI provider settings are unavailable on this server.');
          return;
        }
      }
      setMessage('Could not save the draft. Try again.');
    }
  };

  const submit = handleSubmit(async fields => {
    if (conflict || !canSave) return;
    if (fields.no_key && reviewed?.credential_configured) {
      confirmationTrigger.current = saveButton.current;
      setConfirmation('keyless');
      return;
    }
    await save(fields);
  });

  const reload = async () => {
    if (!active || reloading) return;
    setMessage('');
    setReloading(true);
    try {
      const latest = await onReload();
      if (!latest) {
        setMessage('This connection no longer exists. Your form values are still here.');
        return;
      }
      reset(aiProviderDraftDefaults(latest));
      setReviewed(latest);
      setConflict(false);
      setMessage('Latest saved values loaded.');
      requestAnimationFrame(() => setFocus('name'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        resetField('credential');
        setMessage('Sign in again to reload the saved provider.');
      } else if (error instanceof ApiError && error.status === 404) {
        setMessage('AI provider settings are unavailable on this server. Your form values are still here.');
      } else {
        setMessage('Could not reload the saved provider. Try again.');
      }
    } finally {
      setReloading(false);
    }
  };

  const fieldProps = (field: AIProviderField) => ({
    id: `${id}-${field}`,
    'aria-invalid': Boolean(errors[field]),
    'aria-describedby': errors[field] ? `${id}-${field}-error` : undefined,
  });
  const fieldError = (field: AIProviderField) => errors[field] && (
    <p id={`${id}-${field}-error`} className="text-sm text-destructive">{errors[field]?.message}</p>
  );

  const presetField = register('preset');
  const baseURLField = register('base_url');
  const credentialLabel = reviewed ? 'Replacement credential' : 'API credential';
  const title = reviewed ? 'Edit provider draft' : 'Add provider draft';
  const confirmKeyless = confirmation === 'keyless';

  return (
    <form aria-labelledby={`${id}-heading`} noValidate onSubmit={submit} className="space-y-4 rounded-lg border border-border bg-card p-4">
      <div className="space-y-1">
        <h3 id={`${id}-heading`} className="text-lg font-semibold text-foreground">{title}</h3>
        {reviewed && <p className="text-sm text-muted-foreground">
          Draft revision {reviewed.revision} · {aiProviderActiveRevisionLabel(reviewed)}
        </p>}
      </div>
      <fieldset disabled={isSubmitting || reloading || !active} className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-name`}>Display name</Label>
          <Input {...fieldProps('name')} {...register('name')} autoComplete="off" />
          {fieldError('name')}
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-preset`}>Provider preset</Label>
          <select
            className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
            {...fieldProps('preset')}
            {...presetField}
            onChange={event => {
              const nextPreset = event.target.value as AIProviderPreset;
              const nextUrl = AI_PROVIDER_PRESETS[nextPreset].url;
              if (AI_PROVIDER_PRESETS[nextPreset].protocol !== AI_PROVIDER_PRESETS[preset].protocol
                || aiProviderOrigin(nextUrl) !== aiProviderOrigin(baseUrl)) resetField('credential');
              void presetField.onChange(event);
              setValue('base_url', nextUrl, { shouldDirty: true });
              setValue('no_key', false, { shouldDirty: true });
              if (nextPreset === 'deepgram') setValue('model', 'nova-3', { shouldDirty: true });
            }}
          >
            {Object.entries(AI_PROVIDER_PRESETS).map(([value, option]) => (
              <option key={value} value={value}>{option.label}</option>
            ))}
          </select>
          {fieldError('preset')}
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-base_url`}>API base URL</Label>
          <Input
            {...fieldProps('base_url')}
            {...baseURLField}
            inputMode="url"
            autoComplete="off"
            dir="ltr"
            onChange={event => {
              if (aiProviderOrigin(getValues('base_url')) !== aiProviderOrigin(event.target.value)) {
                resetField('credential');
                setValue('no_key', false, { shouldDirty: true });
              }
              void baseURLField.onChange(event);
            }}
          />
          {fieldError('base_url')}
          {preset === 'custom' && <p className="text-sm text-muted-foreground">Use an HTTPS origin approved by the server.</p>}
        </div>
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-model`}>Model ID</Label>
          <Input {...fieldProps('model')} {...register('model')} autoComplete="off" dir="ltr" />
          {fieldError('model')}
          {active && canSave && !conflict && reviewed && canRequestAIProvider(reviewed) && !destinationChanged && <AIProviderModelDiscovery
              key={`${reviewed.id}:${reviewed.revision}`}
              provider={reviewed}
              onSelect={model => setValue('model', model, { shouldDirty: true, shouldValidate: true })}
              onExpired={onExpired}
            />}
        </div>
        {destinationChanged && <p role="status" className="text-sm text-amber-800 sm:col-span-2">
          {preset === 'custom'
            ? 'The destination changed. Enter a credential for this destination or choose keyless mode for an approved custom HTTPS origin.'
            : 'The destination changed. Enter a credential for this destination.'}
        </p>}
        <div className="min-w-0 space-y-1">
          <Label htmlFor={`${id}-credential`}>{credentialLabel}</Label>
          <Input {...fieldProps('credential')} {...register('credential')} type="password" autoComplete="new-password" dir="ltr" />
          {fieldError('credential')}
          {preset === 'anthropic' && <p className="text-sm text-muted-foreground">Use an Anthropic Claude API key.</p>}
          {preset === 'gemini' && <p className="text-sm text-muted-foreground">Use a Gemini API key from Google AI Studio.</p>}
          {preset === 'deepgram' && <p className="text-sm text-muted-foreground">Speech-to-text only. Audio is sent from the clinic API after operator consent.</p>}
          {reviewed?.credential_configured && !destinationChanged && !noKey && <p className="text-sm text-muted-foreground">
            Leave blank to keep the saved credential for this origin and protocol.
          </p>}
        </div>
        {preset === 'custom' && <div className="space-y-1 sm:self-center">
          <Checkbox {...fieldProps('no_key')} {...register('no_key')} label="Use keyless mode" />
          {fieldError('no_key')}
          {willClearDraftCredential && <p className="text-sm text-amber-800">Saving in keyless mode removes the draft credential.</p>}
        </div>}
      </fieldset>
      {conflict && <div role="alert" className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <p>The saved connection may have changed or been removed, or provider settings may be unavailable. Your draft is preserved. Reload the saved values before trying again.</p>
        <Button type="button" variant="outline" disabled={reloading || !active} onClick={() => void reload()}>
          {reloading ? 'Reloading…' : 'Discard draft and reload'}
        </Button>
      </div>}
      {message && <p role={message === 'Latest saved values loaded.' ? 'status' : 'alert'} className="text-sm">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" ref={saveButton} disabled={isSubmitting || conflict || !canSave}>{isSubmitting ? 'Saving…' : 'Save draft'}</Button>
        <Button type="button" variant="outline" ref={cancelButton} disabled={isSubmitting || reloading || !active} onClick={() => {
          if (isDirty) {
            confirmationTrigger.current = cancelButton.current;
            setConfirmation('discard');
          } else onClose();
        }}>Cancel</Button>
      </div>
      <Dialog open={active && Boolean(confirmation)} onOpenChange={open => {
        if (!open) setConfirmation(null);
      }}>
        <DialogContent onCloseAutoFocus={event => {
          event.preventDefault();
          confirmationTrigger.current?.focus();
        }}>
          <DialogTitle>{confirmKeyless ? 'Remove the draft credential?' : 'Discard provider draft?'}</DialogTitle>
          <DialogDescription>{confirmKeyless
            ? 'Saving in keyless mode removes the stored credential for this draft.'
            : 'Unsaved changes to this form will be lost.'}</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmation(null)}>Keep editing</Button>
            {confirmKeyless
              ? <Button type="button" variant="destructive" disabled={!canSave} onClick={() => {
                setConfirmation(null);
                void handleSubmit(save)();
              }}>Save keyless draft</Button>
              : <Button type="button" variant="destructive" onClick={() => {
                reset();
                onClose();
              }}>Discard draft</Button>}
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}
