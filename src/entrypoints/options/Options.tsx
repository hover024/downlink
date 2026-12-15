import { useEffect, useId, useState } from 'react';
import { browser } from 'wxt/browser';
import { FitnessSettings } from './FitnessSettings';
import type { Settings } from '../../core/settings';
import type { PrivacyMode, SettingField, SourceConfig, SourceInstance } from '../../core/types';
import { send } from '../../lib/messages';
import { loadSettings, saveSettings } from '../../lib/storage';
import { providers } from '../../providers';
import { sources } from '../../sources';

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

const newId = () => Math.random().toString(36).slice(2, 10);

function Field({ field, value, onChange }: { field: SettingField; value: unknown; onChange: (v: string | number) => void }) {
  const id = useId();
  const str = value === undefined || value === null ? '' : String(value);
  let control: React.ReactNode;
  switch (field.type) {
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
  onChange,
  onRemove,
}: {
  inst: SourceInstance;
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
    </div>
  );
}

export function Options() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saved, setSaved] = useState<'idle' | 'saved' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [addType, setAddType] = useState(Object.keys(sources)[0]!);

  useEffect(() => {
    void loadSettings().then(setSettings);
  }, []);

  if (!settings) return null;

  const update = (patch: Partial<Settings>) => {
    setSettings({ ...settings, ...patch });
    setSaved('idle');
  };
  const updateSource = (i: number, next: SourceInstance) => {
    const list = settings.sources.slice();
    list[i] = next;
    update({ sources: list });
  };

  const provider = providers[settings.provider.id] ?? providers.anthropic!;

  const addSource = () => {
    const src = sources[addType]!;
    update({
      sources: [
        ...settings.sources,
        {
          instanceId: newId(),
          sourceId: src.id,
          label: src.name,
          enabled: true,
          privacy: src.defaultPrivacy,
          config: { ...src.defaultConfig },
        },
      ],
    });
  };

  const onSave = async (thenRefresh: boolean) => {
    // Ask for any extra hosts first, while we're still inside the click gesture.
    const origins = settings.sources
      .filter((s) => s.enabled)
      .flatMap((s) => sources[s.sourceId]?.requiredOrigins?.({ ...sources[s.sourceId]!.defaultConfig, ...s.config }) ?? []);
    if (settings.provider.baseUrl) {
      try {
        origins.push(`${new URL(settings.provider.baseUrl).origin}/*`);
      } catch {
        /* invalid URL, ignore */
      }
    }
    try {
      if (origins.length) {
        const ok = await browser.permissions.request({ origins: [...new Set(origins)] });
        if (!ok) setMessage('Some sources need access to their sites; they will fail until you allow it.');
      }
      await saveSettings(settings);
      await send({ type: 'reschedule' });
      if (thenRefresh) void send({ type: 'refresh' });
      setSaved('saved');
      if (!origins.length) setMessage('');
    } catch (e) {
      setSaved('error');
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="options">
      <h1>Downlink</h1>
      <p className="muted">Everything here is stored only in this browser. Your API key goes straight to the model provider.</p>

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
        <h2>Model</h2>
        <div className="grid">
          <label className="field">
            <span className="label">Provider</span>
            <select
              value={provider.id}
              onChange={(e) =>
                update({ provider: { ...settings.provider, id: e.target.value, model: providers[e.target.value]!.defaultModel } })
              }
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
              onChange={(e) => update({ provider: { ...settings.provider, apiKey: e.target.value } })}
            />
          </label>
          <label className="field">
            <span className="label">Base URL (optional)</span>
            <input
              type="url"
              placeholder={provider.id === 'anthropic' ? 'https://api.anthropic.com' : 'http://localhost:11434/v1'}
              value={settings.provider.baseUrl ?? ''}
              onChange={(e) => update({ provider: { ...settings.provider, baseUrl: e.target.value || undefined } })}
            />
          </label>
        </div>
      </section>

      <section>
        <h2>Sources</h2>
        {settings.sources.length === 0 && <p className="muted">No sources yet. Add a calendar, weather or reminders below.</p>}
        {settings.sources.map((inst, i) => (
          <SourceCard
            key={inst.instanceId}
            inst={inst}
            onChange={(next) => updateSource(i, next)}
            onRemove={() => update({ sources: settings.sources.filter((_, j) => j !== i) })}
          />
        ))}
        <div className="add">
          <select value={addType} onChange={(e) => setAddType(e.target.value)}>
            {Object.values(sources).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button onClick={addSource}>Add source</button>
        </div>
        <p className="muted small">{sources[addType]?.description}</p>
      </section>

      <FitnessSettings />

      <div className="savebar">
        <button className="primary" onClick={() => void onSave(false)}>
          Save
        </button>
        <button onClick={() => void onSave(true)}>Save and generate now</button>
        <span className="small muted">{saved === 'saved' ? 'Saved.' : ''}</span>
        {message && <span className={`small ${saved === 'error' ? 'error' : 'muted'}`}>{message}</span>}
      </div>
    </main>
  );
}
