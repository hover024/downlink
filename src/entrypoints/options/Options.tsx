import { STORE_BUILD } from '../../core/store-build';
import { UiLanguage, useText } from '../../i18n/language';
import { LANGUAGES } from '../../i18n/languages';
import { textFor } from '../../i18n/text';
import { STORAGE_KEYS } from '../../lib/storage-keys';
import { FitnessSettings } from './FitnessSettings';
import { ModelPicker } from './ModelPicker';
import { useEffect, useId, useState } from 'react';
import type { BriefGenerationFeedback } from '../../lib/brief-feedback';
import { modelBaseUrl, modelDestination, modelHostPermission, modelKeyRequired } from '../../core/host-permissions';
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
import { sourceSettingsPanels } from './source-panels';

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
  const t = useText();
  const id = useId();
  const str = value === undefined || value === null ? '' : String(value);
  let control: React.ReactNode;
  switch (field.type) {
    case 'account': {
      const candidates = accounts.filter((account) => acceptsAccountProvider(field, account.provider));
      control = (
        <select id={id} value={str} onChange={(e) => onChange(e.target.value)}>
          <option value="">{t("Select an account")}</option>
          {str && !candidates.some((account) => account.accountId === str) && <option value={str}>{t("Account disconnected")}</option>}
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
              {t(o.label)}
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
      <span className="label">{t(field.label)}</span>
      {control}
      {'help' in field && field.help && <span className="help">{t(field.help)}</span>}
    </label>
  );
}

function SourceCard({
  inst,
  accounts,
  modelConsent,
  onChange,
  onRemove,
}: {
  inst: SourceInstance;
  accounts: readonly Account[];
  modelConsent: boolean;
  onChange: (next: SourceInstance) => void;
  onRemove: () => void;
}) {
  const t = useText();
  const source = sources[inst.sourceId];
  if (!source) return null;
  const Panel = sourceSettingsPanels[inst.sourceId];
  const config: SourceConfig = { ...source.defaultConfig, ...inst.config };
  return (
    <details className={`source ${inst.enabled ? '' : 'disabled'}`}>
      <summary className="source-head">
        <input type="checkbox" checked={inst.enabled} aria-label={t('Enable {name}', { name: t(inst.label) })}
          onChange={(event) => onChange({ ...inst, enabled: event.target.checked })} />
        <span className="source-name">{t(inst.label)}</span>
        <span className="tag">{t(PRIVACY.find((mode) => mode.value === inst.privacy)?.label ?? '')}</span>
      </summary>
      <div className="source-body">
        {inst.enabled && inst.privacy === 'full' && !modelConsent &&
          <p className="muted small">{t('Model sharing is off for all sources.')}</p>}
        <label className="field">
          <span className="label">{t('Source name')}</span>
          <input value={inst.label} aria-label={t('Name of {name}', { name: t(inst.label) })}
            onChange={(event) => onChange({ ...inst, label: event.target.value })} />
        </label>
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
          <span className="label">{t("Privacy")}</span>
          <select value={inst.privacy} onChange={(e) => onChange({ ...inst, privacy: e.target.value as PrivacyMode })}>
            {PRIVACY.map((p) => (
              <option key={p.value} value={p.value}>
                {t(p.label)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {Panel && <Panel />}
        <button className="link" aria-label={t('Remove {name}', { name: t(inst.label) })}
          onClick={() => { if (window.confirm(t('Remove source {name}?', { name: t(inst.label) }))) onRemove(); }}>
          {t('Remove')}
        </button>
      </div>
    </details>
  );
}

function preferenceSignature(settings: Settings): string {
  const { accounts: _accounts, oauth: _oauth, revision: _revision, ...preferences } = settings;
  return JSON.stringify(preferences);
}

export function Options() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'error'>('idle');
  const [saving, setSaving] = useState(false);
  const [savedSignature, setSavedSignature] = useState('');
  const [message, setMessage] = useState('');
  const [generation, setGeneration] = useState<BriefGenerationFeedback>();
  const [dataPermissions, setDataPermissions] = useState(false);

  useEffect(() => {
    void detectDataPermissions().then(setDataPermissions);
    void loadSettings().then((value) => { setSettings(value); setSavedSignature(preferenceSignature(value)); });
    return onKeyChange<Settings>(STORAGE_KEYS.settings, (value) => {
      const next = normalizeSettings(value);
      setSettings((draft) => draft ? { ...draft, accounts: next.accounts, oauth: next.oauth } : next);
    });
  }, []);

  const dirty = Boolean(settings && savedSignature && preferenceSignature(settings) !== savedSignature);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!settings) return null;
  const t = textFor(settings.language);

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
  const keyRequired = modelKeyRequired(settings.provider, provider.keyOptional);
  const reload = async () => {
    const value = await loadSettings();
    setSettings(value);
    setSavedSignature(preferenceSignature(value));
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
        throw new Error(t('Enter a whole number from {min} to {max} for Max output tokens.', { min: MIN_BRIEF_MAX_TOKENS, max: MAX_BRIEF_MAX_TOKENS }));
      }
      if (settings.modelConsent || settings.provider.apiKey) modelBaseUrl(settings.provider);
      const active = settings.sources.filter((s) => s.enabled);
      const needsModel = settings.modelConsent && (!keyRequired || Boolean(settings.provider.apiKey.trim()))
        && active.some((s) => s.privacy !== 'local');
      const requirements = active.flatMap((instance) => {
        const source = sources[instance.sourceId];
        return source ? [sourcePermissions(source, instance.config, settings.accounts)] : [];
      });
      const origins = requirements.flatMap(({ origins }) => origins);
      if (needsModel) origins.push(modelHostPermission(settings.provider));
      if (!STORE_BUILD && settings.dailyBackground) origins.push(...BACKGROUND_ORIGINS);
      const data = [
        ...requirements.flatMap(({ data }) => data),
        ...(needsModel ? modelData(settings, sources) : []),
      ];
      const granted = await requestDataPermissions({ origins: [...new Set(origins)] }, data, dataPermissions);
      if (!granted) setMessage(t('Some services need additional permissions. Save again to grant them.'));
      const { accounts: _accounts, oauth: _oauth, ...preferences } = settings;
      const revision = await send({ type: 'save-settings', settings: preferences });
      setSettings((draft) => draft && { ...draft, revision });
      setSavedSignature(preferenceSignature(settings));
      setSaved('saved');
      if (thenRefresh) {
        try {
          setGeneration(await send({ type: 'refresh' }));
        } catch (error) {
          setGeneration({ message: error instanceof Error ? error.message : t('Downlink could not refresh the brief.'), warning: true });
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
    <UiLanguage language={settings.language}>
    <main className="options">
      <h1>Downlink</h1>
      <p className="muted">{t("Add an integration to see its items in your brief. AI summaries are optional.")}</p>

      <nav className="settings-nav" aria-label={t('Settings sections')}>
        <a href="#sources">{t('Sources')}</a><a href="#brief">{t('Brief')}</a>
        <a href="#ai">{t('AI summaries (optional)')}</a>{!STORE_BUILD && <a href="#fitness">{t('Fitness')}</a>}
      </nav>
      {!settings.sources.length && (
        <section>
          <h2>{t('Quick start in two minutes')}</h2>
          <p>{t('Try an ICS calendar, weather and reminders. Add an API key or a local Ollama endpoint if you want an AI summary.')}</p>
          <a href="#sources">{t('Choose sources')}</a>
        </section>
      )}

      <Integrations
        dataPermissions={dataPermissions}
        accounts={settings.accounts}
        instances={settings.sources}
        clientId={settings.oauth.microsoftClientId ?? ''}
        onAddSource={(source, config, enabled) => update({ sources: [...settings.sources, createSource(source, config, enabled)] })}
        onAddMicrosoft={(accountId, selected) => {
          update({ sources: addAccountSources(settings.sources, 'microsoft', accountId, selected) });
        }}
        onAddGoogle={(accountId) => {
          setSettings((draft) => draft && { ...draft, sources: addAccountSources(draft.sources, 'google', accountId) });
          setSaved('idle');
        }}
      />

      <section id="sources">
        <h2>{t("Sources")}</h2>
        {settings.sources.length === 0 && <p className="muted">{t("Use + Integration to choose a source.")}</p>}
        {settings.sources.map((inst, i) => (
          <SourceCard
            key={inst.instanceId}
            inst={inst}
            accounts={settings.accounts}
            modelConsent={settings.modelConsent}
            onChange={(next) => updateSource(i, next)}
            onRemove={() => update({ sources: settings.sources.filter((_, j) => j !== i) })}
          />
        ))}
      </section>

      <section id="brief">
        <h2>{t("Brief")}</h2>
        <div className="grid">
          <label className="field">
            <span className="label">{t("Generate every day at")}</span>
            <input type="time" value={settings.briefTime} onChange={(e) => update({ briefTime: e.target.value })} />
          </label>
          <label className="field">
            <span className="label">{t("Language")}</span>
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
          <span>{t("Open the brief at this time while the browser is running.")}</span>
        </label>
        {!STORE_BUILD && <label className="consent">
          <input type="checkbox" checked={settings.dailyBackground}
            onChange={(e) => update({ dailyBackground: e.target.checked })} />
          <span>{t("Find a new background on Wikimedia Commons each day.")}</span>
        </label>}
        <label className="field">
          <span className="label">{t("About you")}</span>
          <textarea
            value={settings.persona}
            placeholder={t('Backend developer, Gdańsk. Care most about: meetings that need preparation, my stocks, whether tonight is clear for the telescope.')}
            onChange={(e) => update({ persona: e.target.value })}
          />
          <span className="help">{t("Plain text the model reads before writing: your role, priorities, tone.")}</span>
        </label>
      </section>

      <section id="ai">
        <h2>{t("AI summaries (optional)")}</h2>
        <label className="consent">
          <input type="checkbox" checked={settings.modelConsent} onChange={(e) => update({
            modelConsent: e.target.checked, modelBinding: modelDestination(settings.provider),
          })} />
          <span>{t("Allow the selected model to receive my profile text, time zone and source data under each source’s privacy setting.")}</span>
        </label>
        <div className="grid">
          <label className="field">
            <span className="label">{t("Provider")}</span>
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
          <ModelPicker key={modelDestination(settings.provider) ?? settings.provider.id}
            config={settings.provider} provider={provider} binding={settings.modelBinding} dataPermissions={dataPermissions}
            onChange={(model) => update({ provider: { ...settings.provider, model } })} />
          <label className="field">
            <span className="label">{t(keyRequired ? 'API key' : 'API key (optional)')}</span>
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
            <span className="label">{t("Base URL (optional)")}</span>
            <input
              type="url"
              placeholder={provider.id === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'}
              value={settings.provider.baseUrl ?? ''}
              onChange={(e) => changeModelDestination({
                ...settings.provider, baseUrl: e.target.value || undefined,
              })}
            />
            <span className="help">{t("Changing the provider or API address clears the key and turns off model sharing.")}</span>
          </label>
          <label className="field">
            <span className="label">{t("Max output tokens")}</span>
            <input
              type="number"
              min={MIN_BRIEF_MAX_TOKENS}
              max={MAX_BRIEF_MAX_TOKENS}
              step={1}
              value={Number.isNaN(settings.briefMaxTokens) ? '' : settings.briefMaxTokens}
              onChange={(e) => update({ briefMaxTokens: e.currentTarget.valueAsNumber })}
            />
            <span className="help">{t('The output limit per request. A cut-off reply gets one retry, up to {max} tokens.', { max: MAX_BRIEF_MAX_TOKENS })}</span>
          </label>
        </div>
      </section>

      {!STORE_BUILD && <FitnessSettings dataPermissions={dataPermissions} lookbackDays={settings.garminLookbackDays}
        onChangeLookback={(garminLookbackDays) => update({ garminLookbackDays })} />}

      <div className="savebar">
        <button className="primary" disabled={saving} onClick={() => void onSave(false)}>{t("Save")}</button>
        <button disabled={saving} onClick={() => void onSave(true)}>{t("Save and generate now")}</button>
        <span className="small muted" role="status">{saving ? (saved === 'saved' ? t('Generating brief…') : t('Saving…')) : saved === 'saved' ? t('Saved.') : ''}</span>
        {dirty && <span className="small muted" role="status">{t('Unsaved changes')}</span>}
        {message && <span className={`small ${saved === 'error' ? 'error' : 'muted'}`}>{t(message)}</span>}
        {generation && (
          <div className="generation-result small">
            <span className={generation.warning ? 'error' : 'muted'} role={generation.warning ? 'alert' : 'status'}>
              {t(generation.message)}
            </span>
            {' '}<a href="/brief.html" target="_blank" rel="noreferrer">{t("Open brief")}</a>
          </div>
        )}
        {message === SETTINGS_CONFLICT && <button onClick={() => void reload()}>{t("Reload saved settings")}</button>}
      </div>
    </main>
    </UiLanguage>
  );
}
