import type { Source, SourceConfig } from './types';

export function normalizeSourceConfig(source: Pick<Source, 'settings' | 'defaultConfig'>, config: SourceConfig): SourceConfig {
  const values = { ...source.defaultConfig, ...config };
  for (const field of source.settings) {
    if (field.type !== 'number') continue;
    const value = values[field.key];
    const valid = typeof value === 'number' && Number.isFinite(value) ? value : source.defaultConfig[field.key];
    if (typeof valid === 'number') values[field.key] = Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, valid));
  }
  return values;
}
