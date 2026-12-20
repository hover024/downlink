import type { BriefItem, BriefResult } from '../../core/types';

export const PAYMENTS_DUE_SOURCE_ID = 'payments-due';

export function paymentItemKey(item: BriefItem | undefined): string | undefined {
  if (item?.sourceId !== PAYMENTS_DUE_SOURCE_ID) return undefined;
  const key = item.id.split(':').at(-1);
  return key && /^[0-9a-f]{64}$/.test(key) ? key : undefined;
}

export function withoutPaidItems(brief: BriefResult | null, paid: ReadonlySet<string>): BriefResult | null {
  if (!brief || !paid.size) return brief;
  const hidden = new Set(brief.items.filter((item) => paid.has(paymentItemKey(item) ?? '')).map(({ id }) => id));
  if (!hidden.size) return brief;
  const sections = brief.document?.sections.map((section) => ({
    ...section,
    bullets: section.bullets.filter((bullet) => !bullet.itemIds?.some((id) => hidden.has(id))),
  })).filter(({ bullets }) => bullets.length > 0) ?? [];
  return {
    ...brief,
    items: brief.items.filter(({ id }) => !hidden.has(id)),
    groups: brief.groups.map((group) => ({ ...group, itemIds: group.itemIds.filter((id) => !hidden.has(id)) })),
    // The headline has no source references and may mention a hidden payment.
    document: sections.length ? { headline: '', sections } : null,
  };
}
