import type { Account, Source, SourceConfig, SourceInstance } from '../../core/types';
import { sources } from '../../sources';

const accountServices = Object.values(sources).flatMap((source) =>
  source.settings.flatMap((field) => field.type === 'account' ? [{ source, field }] : []),
);

export const standaloneSources = Object.values(sources).filter(
  (source) => !source.requiresConnection && !source.settings.some((field) => field.type === 'account'),
);

export function createSource(source: Source, config: SourceConfig = {}): SourceInstance {
  return {
    instanceId: crypto.randomUUID(),
    sourceId: source.id,
    label: source.name,
    enabled: true,
    privacy: source.defaultPrivacy,
    config: { ...source.defaultConfig, ...config },
  };
}

export function getAccountServices(instances: readonly SourceInstance[], provider: Account['provider'], accountId: string) {
  return accountServices.filter(({ field }) => field.provider === provider).map(({ source, field }) => ({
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
