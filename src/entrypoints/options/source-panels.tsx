import type { ComponentType } from 'react';
import { PAYMENTS_DUE_SOURCE_ID } from '../../sources/payments/items';
import { PaidPaymentsSettings } from './PaidPaymentsSettings';

function PaymentsSettingsPanel() {
  return (
    <>
      <p className="small muted">Для сводки модели нужен режим Send to the model. Модель получит тему, отправителя, данные платежа и короткие фрагменты письма. Для локального списка выберите Keep local.</p>
      <PaidPaymentsSettings />
    </>
  );
}

export const sourceSettingsPanels: Record<string, ComponentType | undefined> = Object.assign(Object.create(null), {
  [PAYMENTS_DUE_SOURCE_ID]: PaymentsSettingsPanel,
});
