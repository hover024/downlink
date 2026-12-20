import type { DataType } from '../core/data-permissions';
import type { Settings } from '../core/settings';
import type { Account, SourceConfig } from '../core/types';
import type { SourceIntegration } from './integration';

export function sourcePermissions<C extends SourceConfig>(source: SourceIntegration<C>, config: SourceConfig, accounts?: readonly Account[]) {
  return {
    origins: source.requiredOrigins?.({ ...source.defaultConfig, ...config }, accounts) ?? [],
    data: source.dataPermissions.collect,
  };
}

export function modelData(settings: Settings, registry: Record<string, Pick<SourceIntegration, 'dataPermissions'>>): DataType[] {
  const data = new Set<DataType>([
    'locationInfo', // The prompt includes the local time zone.
    'personallyIdentifyingInfo', // The configured profile text may identify people.
  ]);
  if (settings.provider.apiKey) data.add('authenticationInfo');
  for (const source of settings.sources) {
    if (!source.enabled || source.privacy !== 'full' || !Object.hasOwn(registry, source.sourceId)) continue;
    for (const type of registry[source.sourceId]!.dataPermissions.modelWhenFull) data.add(type);
  }
  return [...data];
}
