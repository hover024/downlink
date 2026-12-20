import { FitnessSettings } from './FitnessSettings';
import { useEffect, useId, useState } from 'react';
import type { BriefGenerationFeedback } from '../../lib/brief-feedback';
import { modelBaseUrl, modelDestination, modelHostPermission } from '../../core/host-permissions';
import { PAYMENTS_DUE_SOURCE_ID } from '../../core/payment-items';
import { isBriefMaxTokens, MAX_BRIEF_MAX_TOKENS, MIN_BRIEF_MAX_TOKENS, normalizeSettings, SETTINGS_CONFLICT, updateModelDestination, type Settings } from '../../core/settings';
import type { Account, PrivacyMode, SettingField, SourceConfig, SourceInstance } from '../../core/types';
import { send } from '../../lib/messages';
import { detectDataPermissions, requestDataPermissions } from '../../lib/data-consent';
import { loadSettings, onKeyChange } from '../../lib/storage';
import { BACKGROUND_ORIGINS } from '../../lib/wikimedia-background';
import { providers } from '../../providers';
import { sources } from '../../sources';
import { modelData, sourcePermissions } from '../../sources/permissions';
import { Integrations } from './Integrations';
import { acceptsAccountProvider, addAccountSources, createSource } from './integration-sources';
import { PaidPaymentsSettings } from './PaidPaymentsSettings';

const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'ru', label: 'Русский' },
  { value: 'pl', label: 'Polski' },
  { value: 'uk', label: 'Українська' },
  { value: 'de', label: 'Deutsch' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
];

const PRIVACY: { value: PrivacyMode; label: string }[] = [
  { value: 'full', label: 'Send to the model' },
  { value: 'redacted', label: 'Send times only (redact titles)' },
  { value: 'local', label: 'Keep local, show as list' },
];

function Field({ field, value, accounts, onChange }: {
  field: SettingField;
  value: unknown;
  accounts: readonly Account[];
  onChange: (v: string | number) => void;
}) {
  const id = useId();
  const str = value === undefined || value === null ? '' : String(value);
  let control: React.ReactNode;
  switch (field.type) {
    case 'account': {
      const candidates = accounts.filter((account) => acceptsAccountProvider(field, account.provider));
      control = (
        <select id={id} value={str} onChange={(e) => onChange(e.target.value)}>
          <option value="">Select an account</option>
          {str && !candidates.some((account) => account.accountId === str) && <option value={str}>Account disconnected</option>}
          {candidates.map((account) => (
            <option key={account.accountId} value={account.accountId}>
              {account.tenantId ? `${account.label} (${account.tenantId})` : account.label}
            </option>
          ))}
        </select>
      );
      break;
    }
    case 'select':
      control = (
        <select id={id} value={str} onChange={(e) => onChange(e.target.value)}>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
      break;
    case 'textarea':
      control = <textarea id={id} value={str} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />;
      break;
    case 'number':
      control = (
        <input
          id={id}
          type="number"
          value={str}
          min={field.min}
          max={field.max}
          step={field.step}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
      );
      break;
    default:
      control = (
        <input
          id={id}
          type={field.type === 'password' ? 'password' : field.type === 'url' ? 'url' : 'text'}
          value={str}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
  return (
    <label className="field" htmlFor={id}>
      <span className="label">{field.label}</span>
      {control}
      {'help' in field && field.help && <span className="help">{field.help}</span>}
    </label>
  );
}

function SourceCard({
  inst,
  accounts,
  onChange,
  onRemove,
}: {
  inst: SourceInstance;
  accounts: readonly Account[];
  onChange: (next: SourceInstance) => void;
  onRemove: () => void;
}) {
  const source = sources[inst.sourceId];
  if (!source) return null;
  const config: SourceConfig = { ...source.defaultConfig, ...inst.config };
  return (
    <div className={`source ${inst.enabled ? '' : 'disabled'}`}>
      <div className="source-head">
        <label className="toggle">
          <input type="checkbox" checked={inst.enabled} onChange={(e) => onChange({ ...inst, enabled: e.target.checked })} />
          <input className="label-input" value={inst.label} onChange={(e) => onChange({ ...inst, label: e.target.value })} />
        </label>
        <span className="muted small">{source.name}</span>
        <button className="link" onClick={onRemove}>
          Remove
        </button>
      </div>
      <div className="grid">
        {source.settings.map((f) => (
          <Field
            key={f.key}
            field={f}
            value={config[f.key]}
            accounts={accounts}
            onChange={(v) => onChange({ ...inst, config: { ...inst.config, [f.key]: v } })}
          />
        ))}
        <label className="field">
          <span className="label">Privacy</span>
          <select value={inst.privacy} onChange={(e) => onChange({ ...inst, privacy: e.target.value as PrivacyMode })}>
            {PRIVACY.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {inst.sourceId === PAYMENTS_DUE_SOURCE_ID && (
        <>
          <p className="small muted">Для сводки модели нужен режим Send to the model. Используйте для личной почты: модель получит тему, отправителя, данные платежа и короткие фрагменты письма. Для локального списка выберите Keep local.</p>
          <PaidPaymentsSettings />
        </>
      )}
    </div>
  );
}

export function Options() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'error'>('idle');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [generation, setGeneration] = useState<BriefGenerationFeedback>();
  const [dataPermissions, setDataPermissions] = useState(false);

  useEffect(() => {
    void detectDataPermissions().then(setDataPermissions);
    void loadSettings().then(setSettings);
    return onKeyChange<Settings>('settings', (value) => {
      const next = normalizeSettings(value);
      setSettings((draft) => draft ? { ...draft, accounts: next.accounts, oauth: next.oauth } : next);
    });
  }, []);

  if (!settings) return null;

  const update = (patch: Partial<Settings>) => {
    setSettings((draft) => draft && { ...draft, ...patch });
    setSaved('idle');
    setGeneration(undefined);
  };
  const updateSource = (i: number, next: SourceInstance) => {
    const list = settings.sources.slice();
    list[i] = next;
    update({ sources: list });
  };
  const changeModelDestination = (next: Settings['provider']) => {
    const { provider, modelConsent, modelBinding } = updateModelDestination(settings, next);
    update({ provider, modelConsent, modelBinding });
  };

  const provider = providers[settings.provider.id] ?? providers.anthropic!;
  const reload = async () => {
    setSettings(await loadSettings());
    setMessage('');
    setSaved('idle');
    setGeneration(undefined);
  };

  const onSave = async (thenRefresh: boolean) => {
    // Ask for any extra hosts first, while we're still inside the click gesture.
    setSaving(true);
    setSaved('idle');
    setGeneration(undefined);
    setMessage('');
    try {
      if (!isBriefMaxTokens(settings.briefMaxTokens)) {
        throw new Error(`Enter a whole number from ${MIN_BRIEF_MAX_TOKENS} to ${MAX_BRIEF_MAX_TOKENS} for Max output tokens.`);
      }
      if (settings.modelConsent || settings.provider.apiKey) modelBaseUrl(settings.provider);
      const active = settings.sources.filter((s) => s.enabled);
      const needsModel = settings.modelConsent && (provider.keyOptional || Boolean(settings.provider.apiKey))
        && active.some((s) => s.privacy !== 'local');
      const requirements = active.flatMap((instance) => {
        const source = sources[instance.sourceId];
        return source ? [sourcePermissions(source, instance.config, settings.accounts)] : [];
      });
      const origins = requirements.flatMap(({ origins }) => origins);
      if (needsModel) origins.push(modelHostPermission(settings.provider));
      if (settings.dailyBackground) origins.push(...BACKGROUND_ORIGINS);
      const data = [
        ...requirements.flatMap(({ data }) => data),
        ...(needsModel ? modelData(settings, sources) : []),
      ];
      const granted = await requestDataPermissions({ origins: [...new Set(origins)] }, data, dataPermissions);
      if (!granted) setMessage('Some services need additional permissions. Save again to grant them.');
      const { accounts: _accounts, oauth: _oauth, ...preferences } = settings;
      const revision = await send({ type: 'save-settings', settings: preferences });
      setSettings((draft) => draft && { ...draft, revision });
      setSaved('saved');
      if (thenRefresh) {
        try {
          setGeneration(await send({ type: 'refresh' }));
        } catch (error) {
          setGeneration({ message: error instanceof Error ? error.message : 'Downlink could not refresh the brief.', warning: true });
        }
      }
    } catch (e) {
      setSaved('error');
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="options">
      <h1>Downlink</h1>
      <p className="muted">Add an integration to see its items in your brief. AI summaries are optional.</p>

      <Integrations
        dataPermissions={dataPermissions}
        accounts={settings.accounts}
        instances={settings.sources}
        clientId={settings.oauth.microsoftClientId ?? ''}
        onAddSource={(source, config) => update({ sources: [...settings.sources, createSource(source, config)] })}
        onAddMicrosoft={(accountId, selected) => {
          update({ sources: addAccountSources(settings.sources, 'microsoft', accountId, selected) });
        }}
        onAddGoogle={(accountId) => {
          setSettings((draft) => draft && { ...draft, sources: addAccountSources(draft.sources, 'google', accountId) });
          setSaved('idle');
        }}
      />

      <section>
        <h2>Sources</h2>
        {settings.sources.length === 0 && <p className="muted">Use + Integration to choose a source.</p>}
        {settings.sources.map((inst, i) => (
          <SourceCard
            key={inst.instanceId}
            inst={inst}
            accounts={settings.accounts}
            onChange={(next) => updateSource(i, next)}
            onRemove={() => update({ sources: settings.sources.filter((_, j) => j !== i) })}
          />
        ))}
      </section>

      <section>
        <h2>Brief</h2>
        <div className="grid">
          <label className="field">
            <span className="label">Generate every day at</span>
            <input type="time" value={settings.briefTime} onChange={(e) => update({ briefTime: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">Language</span>
            <select value={settings.language} onChange={(e) => update({ language: e.target.value })}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="consent">
          <input type="checkbox" checked={settings.openBriefOnSchedule}
            onChange={(e) => update({ openBriefOnSchedule: e.target.checked })} />
          <span>Open the brief at this time while the browser is running.</span>
        </label>
        <label className="consent">
          <input type="checkbox" checked={settings.dailyBackground}
            onChange={(e) => update({ dailyBackground: e.target.checked })} />
          <span>Find a new background on Wikimedia Commons each day.</span>
        </label>
        <label className="field">
          <span className="label">About you</span>
          <textarea
            value={settings.persona}
            placeholder="Backend developer, Gdańsk. Care most about: meetings that need preparation, my stocks, whether tonight is clear for the telescope."
            onChange={(e) => update({ persona: e.target.value })}
          />
          <span className="help">Plain text the model reads before writing: your role, priorities, tone.</span>
        </label>
      </section>

      <section>
        <h2>AI summaries (optional)</h2>
        <label className="consent">
          <input type="checkbox" checked={settings.modelConsent} onChange={(e) => update({
            modelConsent: e.target.checked, modelBinding: modelDestination(settings.provider),
          })} />
          <span>Allow the selected model to receive my profile text, time zone and source data under each source’s privacy setting.</span>
        </label>
        <div className="grid">
          <label className="field">
            <span className="label">Provider</span>
            <select
              value={provider.id}
              onChange={(e) => changeModelDestination({
                id: e.target.value, model: providers[e.target.value]!.defaultModel, apiKey: '',
              })}
            >
              {Object.values(providers).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="label">Model</span>
            <input value={settings.provider.model} onChange={(e) => update({ provider: { ...settings.provider, model: e.target.value } })} />
          </label>
          <label className="field">
            <span className="label">API key{provider.keyOptional ? ' (optional)' : ''}</span>
            <input
              type="password"
              autoComplete="off"
              value={settings.provider.apiKey}
              onChange={(e) => update({
                provider: { ...settings.provider, apiKey: e.target.value }, modelBinding: modelDestination(settings.provider),
              })}
            />
          </label>
          <label className="field">
            <span className="label">Base URL (optional)</span>
            <input
              type="url"
              placeholder={provider.id === 'anthropic' ? 'https://api.anthropic.com' : 'http://localhost:11434/v1'}
              value={settings.provider.baseUrl ?? ''}
              onChange={(e) => changeModelDestination({
                ...settings.provider, baseUrl: e.target.value || undefined,
              })}
            />
            <span className="help">Changing the provider or API address clears the key and turns off model sharing.</span>
          </label>
          <label className="field">
            <span className="label">Max output tokens</span>
            <input
              type="number"
              min={MIN_BRIEF_MAX_TOKENS}
              max={MAX_BRIEF_MAX_TOKENS}
              step={1}
              value={Number.isNaN(settings.briefMaxTokens) ? '' : settings.briefMaxTokens}
              onChange={(e) => update({ briefMaxTokens: e.currentTarget.valueAsNumber })}
            />
            <span className="help">The output limit per request. A cut-off reply gets one retry, up to {MAX_BRIEF_MAX_TOKENS} tokens.</span>
          </label>
        </div>
      </section>

      <FitnessSettings dataPermissions={dataPermissions} lookbackDays={settings.garminLookbackDays}
        onChangeLookback={(garminLookbackDays) => update({ garminLookbackDays })} />

      <div className="savebar">
        <button className="primary" disabled={saving} onClick={() => void onSave(false)}>
          Save
        </button>
        <button disabled={saving} onClick={() => void onSave(true)}>Save and generate now</button>
        <span className="small muted" role="status">{saving ? (saved === 'saved' ? 'Generating brief…' : 'Saving…') : saved === 'saved' ? 'Saved.' : ''}</span>
        {message && <span className={`small ${saved === 'error' ? 'error' : 'muted'}`}>{message}</span>}
        {generation && (
          <div className="generation-result small">
            <span className={generation.warning ? 'error' : 'muted'} role={generation.warning ? 'alert' : 'status'}>
              {generation.message}
            </span>
            {' '}<a href="/brief.html" target="_blank" rel="noreferrer">Open brief</a>
          </div>
        )}
        {message === SETTINGS_CONFLICT && <button onClick={() => void reload()}>Reload saved settings</button>}
      </div>
    </main>
  );
}
