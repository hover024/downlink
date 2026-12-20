import type { BriefSection } from './types';

export function sectionKind(section: BriefSection | Record<string, unknown>): string | undefined {
  const value = 'kind' in section ? section.kind : undefined;
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,59}$/.test(value) ? value : undefined;
}
