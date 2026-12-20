import { useState } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import { httpsLink } from '../../core/https-link';
import type { BriefBullet, BriefItem } from '../../core/types';
import { mailText } from './brief-items';

const MAIL_PAGE_SIZE = 6;
const listCopy = {
  en: { unread: 'Unread', preview: 'Preview', more: 'More messages', less: 'Show fewer', noSubject: 'No subject' },
  ru: { unread: 'Непрочитано', preview: 'Фрагмент письма', more: 'Показать ещё', less: 'Свернуть список', noSubject: 'Без темы' },
  pl: { unread: 'Nieprzeczytane', preview: 'Podgląd', more: 'Więcej wiadomości', less: 'Pokaż mniej', noSubject: 'Bez tematu' },
  uk: { unread: 'Непрочитано', preview: 'Уривок листа', more: 'Ще листи', less: 'Згорнути список', noSubject: 'Без теми' },
  de: { unread: 'Ungelesen', preview: 'Vorschau', more: 'Weitere Nachrichten', less: 'Weniger anzeigen', noSubject: 'Kein Betreff' },
  es: { unread: 'Sin leer', preview: 'Vista previa', more: 'Más mensajes', less: 'Mostrar menos', noSubject: 'Sin asunto' },
  fr: { unread: 'Non lu', preview: 'Aperçu', more: 'Plus de messages', less: 'Afficher moins', noSubject: 'Sans objet' },
};

export function SummaryBullet({ bullet, items }: { bullet: BriefBullet; items: ReadonlyMap<string, BriefItem> }) {
  const link = bullet.itemIds?.length === 1 ? httpsLink(items.get(bullet.itemIds[0]!)?.url) : undefined;
  return (
    <li className={`bullet ${bullet.priority}`}>
      {link ? (
        <><a href={link} target="_blank" rel="noreferrer">{bullet.text}</a> <span className="small muted">({new URL(link).hostname})</span></>
      ) : bullet.text}
    </li>
  );
}

function MessageDate({ start, format }: { start?: string; format: Intl.DateTimeFormat }) {
  if (!start || !Number.isFinite(Date.parse(start))) return null;
  return <time className="source-list-date small muted" dateTime={start}>{format.format(new Date(start))}</time>;
}

function MessageTitle({ title, url }: { title: string; url?: string }) {
  return url ? <a className="source-list-title" href={url} target="_blank" rel="noreferrer">{title}</a>
    : <span className="source-list-title">{title}</span>;
}

export function MailList({ items, language }: { items: BriefItem[]; language: BriefLanguage }) {
  const [expanded, setExpanded] = useState(false);
  const copy = listCopy[language];
  const format = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' });
  const ordered = [...items].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  const visible = expanded ? ordered : ordered.slice(0, MAIL_PAGE_SIZE);

  return (
    <div className="source-list">
      <ul>
        {visible.map((item) => {
          const { title, sender, preview } = mailText(item);
          return (
            <li className="source-list-row" key={item.id}>
              <div className="source-list-content">
                <MessageTitle title={!title || title === '(no subject)' ? copy.noSubject : title} url={item.url} />
                {(sender || item.meta?.unread === true) && (
                  <div className="mail-meta small muted">
                    {sender && <span className="mail-sender" title={sender}>{sender}</span>}
                    {item.meta?.unread === true && <span className="unread-label">{copy.unread}</span>}
                  </div>
                )}
                {preview && <details className="source-preview small"><summary>{copy.preview}</summary><p>{preview}</p></details>}
              </div>
              <MessageDate start={item.start} format={format} />
            </li>
          );
        })}
      </ul>
      {items.length > MAIL_PAGE_SIZE && (
        <button className="mail-more small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? copy.less : `${copy.more} · ${items.length - MAIL_PAGE_SIZE}`}
        </button>
      )}
    </div>
  );
}

export function PaymentsCard({ items, notes, byId, local, language, onMarkPaid }: {
  items: BriefItem[];
  notes: BriefBullet[];
  byId: ReadonlyMap<string, BriefItem>;
  local: boolean;
  language: BriefLanguage;
  onMarkPaid?: (item: BriefItem) => void;
}) {
  const receivedDate = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' });
  const dueFormat = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' });
  const amountFormat = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  return (
    <section className="card payments-card">
      <h2>Ждёт оплаты{local && <span className="tag">только локально</span>}</h2>
      <div className="source-list">
        {items.length > 0 ? (
          <ul>
            {items.map((item) => {
              const { title, sender, preview } = mailText(item);
              const { amount, currency, dueDate, overdue, confidence } = item.meta ?? {};
              const due = typeof dueDate === 'string' ? new Date(`${dueDate}T00:00:00Z`) : undefined;
              const pdf = typeof item.meta?.attachmentNames === 'string' && /\.pdf(?:,|$)/i.test(item.meta.attachmentNames);
              const details = [
                typeof amount === 'number' ? `${amountFormat.format(amount)} ${currency ?? ''}`.trim() : '',
                due && Number.isFinite(due.getTime()) ? `${overdue ? 'Просрочено с' : 'Оплатить до'} ${dueFormat.format(due)}` : '',
                confidence === 'low' ? `Сумма и срок не найдены в тексте${pdf ? ' · Есть PDF' : ''}` : '',
              ].filter(Boolean);
              return (
                <li className="source-list-row payment-row" key={item.id}>
                  <div className="source-list-content">
                    <MessageTitle title={title} url={item.url} />
                    {details.length > 0 && <strong className={`payment-details small${overdue ? ' overdue' : ''}`}>{details.join(' · ')}</strong>}
                    {sender && <div className="mail-sender small muted">{sender}</div>}
                    {preview && <details className="source-preview small"><summary>Фрагмент письма</summary><p>{preview}</p></details>}
                  </div>
                  <div className="payment-actions">
                    <MessageDate start={item.start} format={receivedDate} />
                    {onMarkPaid && <button className="mark-paid small" aria-label={`Оплачено: ${title}`} onClick={() => onMarkPaid(item)}>Оплачено</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="source-empty small muted">Счетов к оплате нет.</p>}
        {notes.length > 0 && (
          <details className="source-preview payment-notes small">
            <summary>Дополнения из сводки</summary>
            <ul>{notes.map((bullet, index) => <SummaryBullet key={index} bullet={bullet} items={byId} />)}</ul>
          </details>
        )}
      </div>
    </section>
  );
}
