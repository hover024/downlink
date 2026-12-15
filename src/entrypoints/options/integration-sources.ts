import type { Source, SourceConfig, SourceInstance } from '../../core/types';
import { sources } from '../../sources';

export const microsoftServices = [
  { id: 'teams-chats', label: 'Teams chats' },
  { id: 'm365-mail', label: 'Outlook Inbox' },
  { id: 'm365-calendar', label: 'Outlook Calendar' },
] as const;

export type MicrosoftSourceId = typeof microsoftServices[number]['id'];

export const standaloneSources = Object.values(sources).filter(
  (source) => !source.settings.some((field) => field.type === 'account'),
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

export function getMicrosoftSources(instances: readonly SourceInstance[], accountId: string) {
  return microsoftServices.map((service) => ({
    ...service,
    added: instances.some((instance) => instance.sourceId === service.id && instance.config.account === accountId),
  }));
}

export function addMicrosoftSources(instances: SourceInstance[], accountId: string, selected: readonly MicrosoftSourceId[]) {
  const additions = getMicrosoftSources(instances, accountId)
    .filter(({ id, added }) => !added && selected.includes(id))
    .map(({ id }) => createSource(sources[id]!, { account: accountId }));
  return [...instances, ...additions];
}
