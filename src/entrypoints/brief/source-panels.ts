import type { ReactNode } from 'react';
import type { BriefLanguage } from '../../core/brief-language';
import type { BriefResult, BriefSection, SourceInstance } from '../../core/types';
import { usePaymentsPanel } from '../../sources/payments/brief-panel';

export interface BriefPanels {
  brief: BriefResult | null;
  sections: BriefSection[];
  hiddenGroups: ReadonlySet<string>;
  panels: ReactNode;
}

/** Compose source-specific presentation before the generic brief renderer. */
export function useSourceBriefPanels(brief: BriefResult | null, instances: SourceInstance[], language: BriefLanguage, demo: boolean,
  onError: (message?: string) => void): BriefPanels {
  return usePaymentsPanel(brief, instances, language, demo, onError);
}
