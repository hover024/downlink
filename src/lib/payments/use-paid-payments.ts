import { useEffect, useState } from 'react';
import { send } from '../messages';
import { onKeyChange } from '../storage';
import { activePaidPayments, loadPaidPayments, PAID_PAYMENTS_KEY, type PaidPayment } from './storage';

export function usePaidPayments() {
  const [entries, setEntries] = useState<PaidPayment[]>([]);

  useEffect(() => {
    let current = true;
    let changed = false;
    const stop = onKeyChange<unknown>(PAID_PAYMENTS_KEY, (value) => {
      changed = true;
      setEntries(activePaidPayments(value));
    });
    void loadPaidPayments().then((value) => {
      if (current && !changed) setEntries(value);
    }).catch(() => undefined);
    return () => { current = false; stop(); };
  }, []);

  const setPaid = async (key: string, paid: boolean) => {
    await send({ type: 'set-payment-paid', key, paid });
  };

  return { entries, setPaid };
}
