import type { BriefItem } from '../../core/types';

const entities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘',
};

function decodeEntity(entity: string) {
  const name = entity.slice(1, -1).toLowerCase();
  if (!name.startsWith('#')) return Object.hasOwn(entities, name) ? entities[name]! : entity;
  const number = name.startsWith('#x') ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : entity;
}

export function cleanMailText(value: string) {
  return value
    .replace(/&(?:#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, decodeEntity)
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
