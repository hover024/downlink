import type { Account, SettingField, Source, SourceConfig, SourceInstance } from '../../core/types';
import { sources } from '../../sources';

const accountServices = Object.values(sources).filter((source) => !source.requiresConnection).flatMap((source) =>
  source.settings.flatMap((field) => field.type === 'account' ? [{ source, field }] : []),
);

export const standaloneSources = Object.values(sources).filter(
  (source) => !source.requiresConnection && !source.settings.some((field) => field.type === 'account'),
);

export function createSource<C extends SourceConfig>(source: Source<C>, config: SourceConfig = {}, enabled = true): SourceInstance {
  return {
    instanceId: crypto.randomUUID(),
    sourceId: source.id,
    label: source.name,
    enabled,
    privacy: source.defaultPrivacy,
    config: { ...source.defaultConfig, ...config },
  };
}

export function acceptsAccountProvider(field: Extract<SettingField, { type: 'account' }>, provider: Account['provider']): boolean {
  return typeof field.provider === 'string' ? field.provider === provider : field.provider.includes(provider);
}

export function getAccountServices(instances: readonly SourceInstance[], provider: Account['provider'], accountId: string) {
  return accountServices.filter(({ field }) => acceptsAccountProvider(field, provider)).map(({ source, field }) => ({
    id: source.id,
    label: source.name,
    config: { [field.key]: accountId },
    added: instances.some((instance) => instance.sourceId === source.id && instance.config[field.key] === accountId),
  }));
}

export function addAccountSources(instances: SourceInstance[], provider: Account['provider'], accountId: string, selected?: readonly string[]) {
  const additions = getAccountServices(instances, provider, accountId)
    .filter(({ id, added }) => !added && (!selected || selected.includes(id)))
    .map(({ id, config }) => createSource(sources[id]!, config));
  return [...instances, ...additions];
}
