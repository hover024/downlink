import { useText } from '../../i18n/language';
import { useState } from 'react';
import { usePaidPayments } from '../../lib/payments/use-paid-payments';

export function PaidPaymentsSettings() {
  const t = useText();
  const { entries, setPaid } = usePaidPayments();
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  return (
    <details className="payment-history">
      <summary>{t('Show hidden payments ({count})', { count: entries.length })}</summary>
      {entries.length === 0 ? <p className="small muted">{t("There are no hidden payments.")}</p> : (
        <>
          <p className="small muted">{t("Restored payments appear after the next refresh if they still match.")}</p>
          <ul>
            {entries.map((entry) => (
              <li key={entry.key}>
                <span>{[entry.title, entry.amount === undefined ? '' : [entry.amount, entry.currency].join(' ').trim(), entry.dueDate].filter(Boolean).join(' · ')}</span>
                <button disabled={Boolean(pending)} onClick={() => {
                  setPending(entry.key);
                  setError('');
                  void setPaid(entry.key, false).catch((e: unknown) => setError(e instanceof Error ? e.message : t('Could not restore the payment.')))
                    .finally(() => setPending(''));
                }}>{t("Restore")}</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="error small" role="alert">{t(error)}</p>}
    </details>
  );
}
