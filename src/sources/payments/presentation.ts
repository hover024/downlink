import { sectionKind } from '../../core/section-kind';
import type { BriefBullet, BriefItem, BriefResult } from '../../core/types';
import { PAYMENTS_DUE_SOURCE_ID, paymentItemKey } from './items';

export function paymentPresentation(
  brief: BriefResult | null,
  sourceInstances: ReadonlySet<string>,
) {
  const keys = new Map<string, BriefItem>();
  const paymentIds = new Set<string>();
  for (const item of brief?.items ?? []) {
    if (item.sourceId !== PAYMENTS_DUE_SOURCE_ID) continue;
    paymentIds.add(item.id);
    const key = paymentItemKey(item) ?? item.id;
    const existing = keys.get(key);
    if (!existing || (item.start ?? '') > (existing.start ?? '')) keys.set(key, item);
  }

  const groups = brief?.groups.filter((group) =>
    sourceInstances.has(group.instanceId) || group.itemIds.some((id) => paymentIds.has(id))) ?? [];
  const groupIds = new Set(groups.map(({ instanceId }) => instanceId));
  const items = [...keys.values()].sort((a, b) => {
    const due = (item: BriefItem) => typeof item.meta?.daysUntilDue === 'number' ? item.meta.daysUntilDue : Infinity;
    return (due(a) - due(b)) || (b.start ?? '').localeCompare(a.start ?? '');
  });

  const notes: BriefBullet[] = [];
  const sections = brief?.document?.sections.flatMap((section) => {
    if (groupIds.size === 0 && paymentIds.size === 0) return [section];
    const bullets = section.bullets.filter(({ itemIds }) => !itemIds?.length || !itemIds.every((id) => paymentIds.has(id)));
    const hasPaymentSection = sectionKind(section) === PAYMENTS_DUE_SOURCE_ID
      || (bullets.length !== section.bullets.length && section.bullets.every(({ itemIds }) =>
        itemIds?.some((id) => paymentIds.has(id))));
    if (hasPaymentSection) {
      notes.push(...bullets);
      return [];
    }
    return bullets.length ? [{ ...section, bullets }] : [];
  }) ?? [];
  return { sections, notes, groupIds, items, local: groups.length > 0 && groups.every(({ privacy }) => privacy === 'local') };
}
