import { useState } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import type { BriefItem, BriefResult, SourceInstance } from '../../core/types';
import { PaymentsCard } from '../../entrypoints/brief/SourceLists';
import type { BriefPanels } from '../../entrypoints/brief/source-panels';
import { usePaidPayments } from '../../lib/payments/use-paid-payments';
import { PAYMENTS_DUE_SOURCE_ID, paymentItemKey, withoutPaidItems } from './items';
import { paymentPresentation } from './presentation';

export function usePaymentsPanel(brief: BriefResult | null, instances: SourceInstance[], language: BriefLanguage, demo: boolean,
  onError: (message?: string) => void): BriefPanels {
  const { entries, setPaid } = usePaidPayments();
  const [marking, setMarking] = useState<string[]>([]);
  const visible = demo ? brief : withoutPaidItems(brief, new Set([...entries.map(({ key }) => key), ...marking]));
  const sourceIds = new Set(instances.filter(({ sourceId }) => sourceId === PAYMENTS_DUE_SOURCE_ID).map(({ instanceId }) => instanceId));
  const view = paymentPresentation(visible, sourceIds);
  const markPaid = (item: BriefItem) => {
    const key = paymentItemKey(item);
    if (!key || marking.includes(key)) return;
    onError(undefined);
    setMarking((keys) => [...keys, key]);
    void setPaid(key, true).catch((error: unknown) => {
      onError(error instanceof Error ? error.message : 'Could not save the payment mark.');
    }).finally(() => setMarking((keys) => keys.filter((entry) => entry !== key)));
  };
  return {
    brief: visible,
    sections: view.sections,
    hiddenGroups: view.groupIds,
    panels: view.groupIds.size || view.items.length ? (
      <PaymentsCard items={view.items} notes={view.notes} local={view.local}
        byId={new Map(visible?.items.map((item) => [item.id, item]))} language={language} onMarkPaid={demo ? undefined : markPaid} />
    ) : null,
  };
}
