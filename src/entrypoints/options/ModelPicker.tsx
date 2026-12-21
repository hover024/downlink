import { useEffect, useRef, useState } from 'react';
import { HttpError } from '../../core/http-error';
import { modelDestination, modelHostPermission, modelKeyRequired } from '../../core/host-permissions';
import type { LLMProvider, ProviderConfig } from '../../core/types';
import { useText } from '../../i18n/language';
import { requestDataPermissions } from '../../lib/data-consent';
import { readOnlyFetch } from '../../lib/read-only-fetch';
import { checkModel } from '../../providers/check-model';
import { listCompatibleModels, recommendedModels, type ModelOption } from '../../providers/model-catalog';

interface Props {
  config: ProviderConfig;
  provider: LLMProvider;
  binding?: string;
  dataPermissions: boolean;
  onChange: (model: string) => void;
}

export function ModelPicker({ config, provider, binding, dataPermissions, onChange }: Props) {
  const t = useText();
  const [available, setAvailable] = useState<ModelOption[]>();
  const [pending, setPending] = useState<'list' | 'test'>();
  const [status, setStatus] = useState<{ message: string; error?: boolean }>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setAvailable(undefined);
    setPending(undefined);
    setStatus(undefined);
    return () => active.current?.abort();
  }, [config.apiKey]);

  const recommended = recommendedModels(config);
  const options = available ?? recommended;
  const destination = modelDestination(config);
  const hasKey = Boolean(config.apiKey.trim());
  const canConnect = Boolean(destination && (
    hasKey ? binding === destination : !modelKeyRequired(config, provider.keyOptional)
  ));

  async function connect(action: 'list' | 'test') {
    // Contact the configured endpoint only after an explicit click and permission grant.
    if (!canConnect || pending) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]);
    active.current = controller;
    setPending(action);
    setStatus(undefined);
    try {
      const allowed = await requestDataPermissions(
        { origins: [modelHostPermission(config)] }, hasKey ? ['authenticationInfo'] : [], dataPermissions,
      );
      signal.throwIfAborted();
      if (!allowed) {
        setStatus({ message: t('Allow access to the model endpoint first.'), error: true });
        return;
      }

      const guardedFetch = readOnlyFetch((input, init) => fetch(input, init));
      if (action === 'list') {
        const models = await listCompatibleModels(config, guardedFetch, signal);
        signal.throwIfAborted();
        setAvailable(models);
        setStatus({ message: models.length ? t('Models loaded.') : t('The endpoint returned no supported models.') });
      } else {
        const model = await checkModel(provider, config, guardedFetch, signal);
        signal.throwIfAborted();
        setStatus({ message: t('{model} returned a valid sample brief.', { model }) });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof HttpError
        ? t('Model endpoint returned HTTP {status}. Check the key and project access.', { status: error.status })
        : t(action === 'list' ? 'Could not load models from this endpoint.' : 'The model check failed. Check the endpoint and selected model.');
      setStatus({ message, error: true });
    } finally {
      if (active.current === controller) {
        active.current = null;
        setPending(undefined);
      }
    }
  }

  return (
    <div>
      <label className="field">
        <span className="label">{t('Model')}</span>
        <select value={config.model} disabled={Boolean(pending)} onChange={(event) => {
          onChange(event.target.value);
          setStatus(undefined);
        }}>
          <option value="">{t('Use the provider default')}</option>
          {config.model && !options.some(({ id }) => id === config.model) && (
            <option value={config.model}>{config.model}</option>
          )}
          {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="account-actions">
        {provider.id === 'openai-compatible' && (
          <button type="button" disabled={!canConnect || Boolean(pending)} onClick={() => void connect('list')}>
            {t(pending === 'list' ? 'Loading models…' : 'Load available models')}
          </button>
        )}
        <button type="button" disabled={!canConnect || Boolean(pending)} onClick={() => void connect('test')}>
          {t(pending === 'test' ? 'Testing model…' : 'Test model')}
        </button>
      </div>
      <p className="small muted">{t('The model test sends a fictional reminder. Provider charges may apply.')}</p>
      {status && <p role="status" className={status.error ? 'small error' : 'small muted'}>{status.message}</p>}
      {!recommended.length && (
        <details>
          <summary className="small">{t('Enter a model ID manually')}</summary>
          <label className="field">
            <span className="label">{t('Model ID')}</span>
            <input value={config.model} disabled={Boolean(pending)} onChange={(event) => onChange(event.target.value)} />
          </label>
        </details>
      )}
    </div>
  );
}
