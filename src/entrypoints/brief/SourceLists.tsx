import { textFor } from '../../i18n/text';
import { useText } from '../../i18n/language';
import { mailCopy } from '../../i18n/mail';
import { useState } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import { httpsLink } from '../../core/https-link';
import type { BriefBullet, BriefItem } from '../../core/types';
import { mailText } from './brief-items';

const MAIL_PAGE_SIZE = 6;

export function SummaryBullet({ bullet, items }: { bullet: BriefBullet; items: ReadonlyMap<string, BriefItem> }) {
  const t = useText();
  const link = bullet.itemIds?.length === 1 ? httpsLink(items.get(bullet.itemIds[0]!)?.url) : undefined;
  return (
    <li className={`bullet ${bullet.priority}`}>
      {bullet.priority === 'high' && <span className="sr-only">{t('Important')}. </span>}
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
  const copy = mailCopy[language];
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
  const t = textFor(language);
  const receivedDate = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' });
  const dueFormat = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' });
  const amountFormat = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  return (
    <section className="card payments-card">
      <h2>{t('Payments due')}{local && <span className="tag">{t("local only")}</span>}</h2>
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
                due && Number.isFinite(due.getTime()) ? `${overdue ? t('Overdue since') : t('Pay by')} ${dueFormat.format(due)}` : '',
                confidence === 'low' ? `${t('The message has no amount or due date')}${pdf ? ' · ' + t('PDF attached') : ''}` : '',
              ].filter(Boolean);
              return (
                <li className="source-list-row payment-row" key={item.id}>
                  <div className="source-list-content">
                    <MessageTitle title={title} url={item.url} />
                    {details.length > 0 && <strong className={`payment-details small${overdue ? ' overdue' : ''}`}>{details.join(' · ')}</strong>}
                    {sender && <div className="mail-sender small muted">{sender}</div>}
                    {preview && <details className="source-preview small"><summary>{t("Preview")}</summary><p>{preview}</p></details>}
                  </div>
                  <div className="payment-actions">
                    <MessageDate start={item.start} format={receivedDate} />
                    {onMarkPaid && <button className="mark-paid small" aria-label={`${t('Paid')}: ${title}`} onClick={() => onMarkPaid(item)}>{t("Paid")}</button>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="source-empty small muted">{t("No payments due.")}</p>}
        {notes.length > 0 && (
          <details className="source-preview payment-notes small">
            <summary>{t("Notes from the summary")}</summary>
            <ul>{notes.map((bullet, index) => <SummaryBullet key={index} bullet={bullet} items={byId} />)}</ul>
          </details>
        )}
      </div>
    </section>
  );
}
