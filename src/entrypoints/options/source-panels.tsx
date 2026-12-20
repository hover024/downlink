import { useText } from '../../i18n/language';
import type { ComponentType } from 'react';
import { PAYMENTS_DUE_SOURCE_ID } from '../../sources/payments/items';
import { PaidPaymentsSettings } from './PaidPaymentsSettings';

function PaymentsSettingsPanel() {
  const t = useText();
  return (
    <>
      <p className="small muted">{t("Use Send to the model for payment summaries. The model receives the subject, sender, payment fields and short excerpts. Use Keep local for a local list.")}</p>
      <PaidPaymentsSettings />
    </>
  );
}

export const sourceSettingsPanels: Record<string, ComponentType | undefined> = Object.assign(Object.create(null), {
  [PAYMENTS_DUE_SOURCE_ID]: PaymentsSettingsPanel,
});
