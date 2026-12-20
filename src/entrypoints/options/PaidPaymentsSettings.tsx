import { useState } from 'react';
import { usePaidPayments } from '../../lib/payments/use-paid-payments';

export function PaidPaymentsSettings() {
  const { entries, setPaid } = usePaidPayments();
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');

  return (
    <details className="payment-history">
      <summary>Показать скрытые ({entries.length})</summary>
      {entries.length === 0 ? <p className="small muted">Скрытых платежей пока нет.</p> : (
        <>
          <p className="small muted">Возвращённые позиции появятся при обновлении сводки, если всё ещё подходят под условия поиска.</p>
          <ul>
            {entries.map((entry) => (
              <li key={entry.key}>
                <span>{[entry.title, entry.amount === undefined ? '' : [entry.amount, entry.currency].join(' ').trim(), entry.dueDate].filter(Boolean).join(' · ')}</span>
                <button disabled={Boolean(pending)} onClick={() => {
                  setPending(entry.key);
                  setError('');
                  void setPaid(entry.key, false).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Не удалось вернуть платёж.'))
                    .finally(() => setPending(''));
                }}>Вернуть</button>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </details>
  );
}
