import type { BriefItem, PrivacyMode } from './types';

/**
 * Prepare items for the LLM according to the source's privacy mode.
 * Returns `null` for `local` sources: they never leave the browser.
 */
export function applyPrivacy(items: BriefItem[], mode: PrivacyMode): BriefItem[] | null {
  if (mode === 'local') return null;
  if (mode === 'full') return items;
  return items.map((item, i) => {
    const redacted: BriefItem = {
      id: item.id,
      sourceId: item.sourceId,
      kind: item.kind,
      title: `[${item.kind} ${i + 1}]`,
    };
    if (item.start) redacted.start = item.start;
    if (item.end) redacted.end = item.end;
    if (item.allDay) redacted.allDay = item.allDay;
    return redacted;
  });
}
