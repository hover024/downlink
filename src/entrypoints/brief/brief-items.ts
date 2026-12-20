import { DomUtils, parseDocument } from 'htmlparser2';
import { PAYMENTS_DUE_SOURCE_ID, paymentItemKey } from '../../core/payment-items';
import type { BriefBullet, BriefItem, BriefResult } from '../../core/types';

const paymentHeading = /^(?:жд[её]т оплаты|к оплате|счета к оплате|счета и платежи|ожидают оплаты|payments? due|bills? due|pending payments|unpaid (?:bills|invoices)|do zapłaty|rachunki do zapłaty|очікує оплати|до сплати|offene rechnungen|pagos pendientes|factures à payer)(?:$|\s*[:(—–-])/iu;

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
    if (paymentHeading.test(section.title.trim())) {
      notes.push(...bullets);
      return [];
    }
    return bullets.length ? [{ ...section, bullets }] : [];
  }) ?? [];
  return { sections, notes, groupIds, items, local: groups.length > 0 && groups.every(({ privacy }) => privacy === 'local') };
}

export function cleanMailText(value: string) {
  return value
    .replace(/&(?:#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (entity) => DomUtils.textContent(parseDocument(entity)))
    .replace(/[\u00ad\u034f\u200b\u2060\ufeff]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function mailText(item: BriefItem): { title: string; sender?: string; preview?: string } {
  const title = cleanMailText(item.title);
  const detail = item.detail?.trim() ?? '';
  const separator = detail.indexOf(' — ');
  if (separator > 0) {
    return {
      title,
      sender: cleanMailText(detail.slice(0, separator)).replace(/^"?(.+?)"?\s+<[^<>]+>$/, '$1') || undefined,
      preview: cleanMailText(detail.slice(separator + 3)) || undefined,
    };
  }
  if (/^[^\s<>]+@[^\s<>]+$/u.test(detail) || /^.{1,180}\s<[^<>\s]+@[^<>\s]+>$/u.test(detail)) {
    return { title, sender: cleanMailText(detail).replace(/^"?(.+?)"?\s+<[^<>]+>$/, '$1') };
  }
  return { title, preview: cleanMailText(detail) || undefined };
}
